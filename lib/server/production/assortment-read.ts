import { getModel } from "@/lib/catalog";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { constructorPreview } from "@/lib/gb-constructor/snapshot";
import { coversHeightRange } from "@/lib/production/patternDirectory";
import type { GarmentSize } from "@/lib/production/assortmentTypes";
import { database } from "../db";
import { productBatch, availableStock } from "../batches";
import { buyerColor } from "../partner-constructor";
import { isPilotModel } from "@/lib/production/pilotModels";
import { RequestError } from "../errors";
import { list, record, type Records } from "./assortment-store";

type Row = { id: number } & Record<string, unknown>;
type Params = URLSearchParams;
const named = (rows: {id: number; name: string}[], id: number | null) => rows.find(row => row.id === id)?.name ?? null;
const int = (value: string | null, fallback = 0) => {
  if (!value) return fallback;
  if (!/^\d{1,10}$/.test(value)) throw new RequestError("Некорректный номер страницы или записи.", 422);
  return Number(value);
};

function dimensions(size: GarmentSize | null, axis: "length" | "width", page: number) {
  const minimum = Number(size?.[`min_${axis}_cm`]);
  const maximum = Number(size?.[`max_${axis}_cm`]);
  const count = minimum && maximum ? Math.floor(Math.round((maximum - minimum) * 100) / 100) + 1 : 0;
  if (page && page * 6 >= count) throw new RequestError("Размерная сетка изменилась. Выберите размер заново.", 409);
  return {
    count, pages: Math.ceil(count / 6),
    values: Array.from({ length: Math.min(6, count - page * 6) }, (_, index) => String(Number((minimum + page * 6 + index).toFixed(2)))),
  };
}

function requiredSlots(size: GarmentSize) {
  return dimensions(size, "width", 0).count * dimensions(size, "length", 0).count
    * (Number(size.allow_standard_sleeve) + Number(size.allow_height_sleeve));
}

function completeSlots(size: GarmentSize, patterns: Records["patterns"][]) {
  const slots = new Map<string, Records["patterns"][]>();
  for (const pattern of patterns) {
    if (!pattern.is_active || pattern.garment_size_id !== size.id) continue;
    const bands = slots.get(pattern.grid_key) ?? [];
    bands.push(pattern);
    slots.set(pattern.grid_key, bands);
  }
  return [...slots.values()].filter(bands => coversHeightRange(size, bands)).length;
}

function coverage(model: Records["models"], params: Params) {
  const id = int(params.get("size_id"));
  const size = model.sizes.find(s => id ? s.id === id : s.is_active) ?? null;
  if (id && !size) throw new RequestError("Размер не найден.", 404);
  if (params.has("expected_size_version") && int(params.get("expected_size_version")) !== size?.version)
    throw new RequestError("Сетка мерок изменилась. Выберите размер заново.", 409);
  const width_page = int(params.get("width_page")), length_page = int(params.get("length_page"));
  const width = dimensions(size, "width", width_page), length = dimensions(size, "length", length_page);
  const patterns = list("patterns").filter(p => p.garment_model_id === model.id && p.garment_size_id === size?.id && p.is_active);
  return {
    model, size, pattern: null, step_cm: "1.00", width_page, length_page,
    width_count: width.count, width_pages: width.pages, width_values: width.values,
    length_count: length.count, length_pages: length.pages, length_values: length.values,
    required_count: String(size ? requiredSlots(size) : 0), uploaded_count: size ? completeSlots(size, patterns) : 0,
    items: patterns.filter(p => width.values.includes(p.width_cm) && length.values.includes(p.length_cm)),
  };
}

function cardSummary(card: Records["tech-cards"]) {
  const model = record("models", card.garment_model_id);
  const latest = card.revisions.at(-1)!;
  return { id: card.id, code: card.code, garment_model_id: model.id, garment_model_name: model.name, is_active: model.is_active,
    latest_revision_number: latest.revision_number, latest_revision_status: latest.status, latest_revision_name: latest.name_snapshot,
    checkpoint_count: latest.checkpoints.length, draft_revision_number: latest.status === "draft" ? latest.revision_number : null };
}

function directory(kind: string, params: Params): Row[] {
  const models = list("models");
  const modelName = (id: number) => named(models, id);
  switch (kind) {
    case "model-categories":
    case "product-categories": {
      const items = list(kind === "model-categories" ? "models" : "products");
      return list(kind).map(category => ({ ...category, code: "code" in category ? category.code : category.slug,
        item_count: items.filter(item => item.category_id === category.id).length }));
    }
    case "models": {
      const categories = list("model-categories"), products = list("products"), cards = list("tech-cards");
      return models.map(({ id, name, code, category_id, sizes, is_active, base_weight_g }) => {
        const card = cards.find(c => c.garment_model_id === id)?.revisions.find(r => r.status === "published");
        return { id, name, code, category_id, is_active, base_weight_g, category_name: named(categories, category_id),
          size_count: sizes.filter(s => s.is_active).length, product_count: products.filter(p => p.garment_model_id === id).length,
          tech_card_name: card?.name_snapshot ?? null, tech_card_revision: card?.revision_number ?? null };
      });
    }
    case "accessory-categories":
    case "fabrics":
    case "boxes": return list(kind).map(row => ({ ...row }));
    case "accessories": {
      const categories = list("accessory-categories"), requirements = list("accessory-requirements");
      return list(kind).map(row => ({ ...row, category_name: named(categories, row.category_id),
        model_count: requirements.filter(r => r.accessory_id === row.id).length }));
    }
    case "accessory-requirements": {
      const accessories = list("accessories");
      return list(kind).map(row => ({ ...row, accessory_name: named(accessories, row.accessory_id),
        garment_model_name: modelName(row.garment_model_id) }));
    }
    case "fabric-requirements": {
      const fabrics = list("fabrics");
      return list(kind).map(row => ({ ...row, fabric_name: named(fabrics, row.fabric_id),
        garment_model_name: modelName(row.garment_model_id) }));
    }
    case "packaging-rules": {
      const boxes = list("boxes");
      return list(kind).map(row => ({ ...row, box_name: named(boxes, row.box_id),
        box_capacity: boxes.find(b => b.id === row.box_id)?.max_items, garment_model_name: modelName(row.garment_model_id) }));
    }
    case "patterns": return list(kind).map(row => {
      const size = models.find(m => m.id === row.garment_model_id)?.sizes.find(s => s.id === row.garment_size_id);
      return { ...row, size_code: size?.code ?? "Архив", size_is_active: size?.is_active ?? false,
        garment_model_name: modelName(row.garment_model_id) };
    });
    case "pattern-sizes": {
      const id = int(params.get("model_id"));
      return models.filter(m => !id || m.id === id).flatMap(m => m.sizes.map(s => ({
        ...s, id: s.id!, name: s.code, garment_model_id: m.id,
      })));
    }
    case "pattern-models": {
      const patterns = list("patterns");
      return models.flatMap(({ id, name, code, is_active, version, sizes }) => {
        const items = patterns.filter(p => p.garment_model_id === id);
        if (params.has("pattern_active") && !items.some(p => p.is_active === (params.get("pattern_active") === "true"))) return [];
        const required = sizes.filter(s => s.is_active).reduce((sum, size) => sum + requiredSlots(size), 0);
        return [{ id, name, code, is_active, version, garment_model_id: id, pattern_count: items.length,
          uploaded_count: sizes.filter(s => s.is_active).reduce((sum, size) => sum + completeSlots(size, items), 0), required_count: String(required),
          keywords: items.map(p => p.code).join(" ") }];
      });
    }
    case "tech-cards": return list(kind).map(cardSummary);
    case "tech-card-models": {
      const linked = new Set(list("tech-cards").map(card => card.garment_model_id));
      return models.filter(m => m.is_active && !linked.has(m.id)).map(({ id, code, name, is_active }) => ({ id, code, name, is_active }));
    }
    default: throw new RequestError("Справочник не найден.", 404);
  }
}

// Partner designs remain controlled by the partner flow. The CRM gets a read-only
// projection of published items and never sees drafts in its preset editor.
function partnerProducts() {
  const rows = database().prepare(`SELECT p.rowid AS id, p.name, p.slug, p.model_id, d.id AS design_id, d.product_id, d.price
    FROM partner_items p LEFT JOIN partner_constructor_designs d ON d.item_id=p.id AND d.current=1
    WHERE p.status='published'`).all();
  return rows.map(row => {
    const model = getModel(String(row.model_id));
    const product = constructorProduct(Number(row.product_id));
    return {
      id: Number(row.id), version: 1, title: String(row.name), slug: row.slug, category_id: null, category_name: null,
      garment_model_id: product?.id ?? null, garment_model_name: product?.title ?? model?.name ?? null,
      preset_source: "user", price: String(row.price ?? model?.price ?? 0), old_price: null, is_active: true,
      stock_quantity: productBatch(String(row.model_id))?.remaining ?? 0, variant_count: product?.variants.length ?? 1,
      image_url: row.design_id ? constructorPreview(String(row.design_id)) : model?.image ?? null,
      sku: null, tags: [], communities: [], community_count: 0,
    };
  });
}

// Do not persist dashboard totals. An expired hold can restore stock between
// reads, without an administrative edit or a background job.
export function withAvailability(product: Records["products"]): Records["products"] {
  if (!isPilotModel(product.id)) return product;
  const variants = product.variants.map(row => {
    const available = availableStock(`garment-buro-${product.id}`, row.size!, buyerColor(row.color_hex), row.stock_quantity);
    return { ...row, available_stock_quantity: available, reserved_quantity: row.stock_quantity - available };
  });
  const available = variants.reduce((sum, row) => sum + row.available_stock_quantity, 0);
  return { ...product, variants, available_stock_quantity: available, reserved_quantity: product.stock_quantity - available };
}

function productRows(source: string | null) {
  if (source === "user") return partnerProducts();
  const categories = list("product-categories"), models = list("models");
  return list("products").map(withAvailability).map(p => ({
    id: p.id, version: p.version, title: p.title, slug: p.slug, price: String(p.price), old_price: p.old_price == null ? null : String(p.old_price),
    category_id: p.category_id, category_name: named(categories, p.category_id), garment_model_id: p.garment_model_id,
    garment_model_name: named(models, p.garment_model_id), is_active: p.is_active, tags: p.tags,
    image_url: p.image_left || p.mobile_card_image || p.gallery_images?.split(",")[0] || p.variants[0]?.preview_image || null,
    stock_quantity: p.available_stock_quantity, variant_count: p.variants.length, sku: p.variants[0]?.sku ?? null,
    preset_source: p.preset_source, communities: [], community_count: 0,
  }));
}

function stock(row: Row) {
  const balance = row.balance as Records["fabrics"]["balance"];
  return Number(row.stock_quantity ?? balance?.available_meters ?? 0);
}

function page(rows: Row[], params: Params, options = false) {
  const limit = Math.max(1, Math.min(100, int(params.get("limit"), 24)));
  const query = params.get("query")?.toLocaleLowerCase("ru").trim();
  const stockFilter = params.get("stock"), active = params.get("active");
  const category = int(params.get("category_id")), model = int(params.get("model_id") || params.get("garment_model_id"));
  const status = params.get("revision_status"), size = int(params.get("size_id"));
  const filtered = rows.filter(row => {
    if (active && row.is_active !== (active === "true")) return false;
    if (status && status !== row.latest_revision_status) return false;
    if (category && row.category_id !== category) return false;
    if (model && model !== row.garment_model_id) return false;
    if (size && size !== row.garment_size_id) return false;
    const available = stock(row) > Number(row.minimum_stock_quantity ?? row.minimum_stock_meters ?? 0);
    if (stockFilter === "available" && !available || ["low", "empty"].includes(stockFilter || "") && available) return false;
    return !query || [row.name, row.code, row.slug, row.title, row.sku, row.color_name, row.garment_model_name,
      row.latest_revision_name, row.tags, row.keywords].join(" ").toLocaleLowerCase("ru").includes(query);
  });
  const [sort, direction] = (options ? "id:asc" : params.get("sort") || "id:asc").split(":");
  function value(row: Row) {
    switch (sort) {
      case "price": return Number(row.price ?? row.unit_cost ?? row.cost_per_meter ?? row.cost_per_kg ?? 0);
      case "stock": return stock(row);
      case "sizes": return row.size_count;
      case "products": return row.product_count;
      case "capacity": return row.max_items;
      case "variants": return row.variant_count;
      case "revision": return row.latest_revision_number;
      case "model": return row.garment_model_name ?? row.name;
      case "title": case "name": case "code": return row[sort];
      default: return row.id;
    }
  }
  filtered.sort((a, b) => {
    const x = value(a), y = value(b);
    const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ru");
    return (direction === "desc" ? -order : order) || a.id - b.id;
  });
  const cursor = int(params.get("cursor"));
  const offset = cursor ? filtered.findIndex(row => row.id === cursor) + 1 : 0;
  if (cursor && !offset) throw new RequestError("Запись изменилась. Обновите список.", 422);
  const items = filtered.slice(offset, offset + limit);
  const next = offset + limit < filtered.length ? items.at(-1)!.id : null;
  return { items, next_cursor: next === null || options ? next : String(next) };
}

const selected = <T extends { id: number }>(ids: string[], rows: T[]) => {
  const wanted = new Set(ids.map(id => int(id)));
  return rows.filter(row => wanted.has(row.id));
};

export function readAssortment(path: string[], params: Params) {
  const [kind, sub, action, arg] = path;
  switch (kind) {
    case "directory": {
      if (sub === "selected") return selected(params.getAll("ids"), directory(params.get("kind") || "", params));
      return page(directory(sub === "categories" ? action : sub, params), params);
    }
    case "editor-options": {
      if (sub === "models" && action) {
        const model = record("models", int(action));
        const ids = params.getAll("selected_size_ids").map(id => int(id));
        return { ...model, sizes: model.sizes.filter(size => ids.includes(size.id!)) };
      }
      if (sub === "selected-fabrics") return selected(params.getAll("ids"), list("fabrics"));
      return page(directory(sub === "sizes" ? "pattern-sizes" : sub, params), params, true);
    }
    case "products": return sub ? withAvailability(record(kind, int(sub))) : page(productRows(params.get("source")), params);
    case "product-counts": return {
      garment_buro: list("products").length, communities: 0,
      user: database().prepare("SELECT COUNT(*) AS n FROM partner_items WHERE status='published'").get()!.n,
    };
    case "models": {
      const model = record(kind, int(sub));
      if (action === "pattern-coverage") return coverage(model, params);
      if (action === "pattern-size") {
        const size = model.sizes.find(row => row.id === int(arg));
        if (!size) throw new RequestError("Размер модели не найден.", 404);
        return { model, size, pattern: null };
      }
      return model;
    }
    case "patterns": {
      const pattern = record(kind, int(sub));
      const model = record("models", pattern.garment_model_id);
      const size = model.sizes.find(row => row.id === pattern.garment_size_id);
      if (!size) throw new RequestError("Размер лекала снят с производства.", 409);
      return { pattern, model, size };
    }
    case "tech-cards": {
      const card = record(kind, int(sub));
      return { ...cardSummary(card), source: card.revisions.at(-1) };
    }
    case "model-categories": case "product-categories": return record(kind, int(sub));
    default: throw new RequestError("Раздел не найден.", 404);
  }
}
