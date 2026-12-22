import { buyerColor } from "@/lib/gb-constructor/colors";
import { database, transaction } from "../db";
import { RequestError } from "../errors";
import { constructorCatalog } from "@/lib/gb-constructor/catalog";
import { getProductDimensions, getFitRangeForSize } from "@/lib/gb-constructor/utils/constructor";
import { emptySize } from "@/lib/production/modelEditor";
import { emptyPresetEditor } from "@/lib/production/presetEditor";
import type { ModelDetail } from "@/lib/production/referenceDirectory";
import type {
  GarmentModelCategory, ProductCategory, ProductDetail, Fabric, FabricRequirement, Pattern,
  AccessoryCategory, Accessory, AccessoryRequirement, PackagingBox, PackagingRule, TechCheckpoint,
} from "@/lib/production/assortmentTypes";

export type Revision = {
  id: number;
  revision_number: number;
  status: "draft" | "published" | "archived";
  name_snapshot: string;
  description_snapshot: string | null;
  checkpoints: TechCheckpoint[];
};
export type Records = {
  "model-categories": GarmentModelCategory;
  "product-categories": ProductCategory;
  models: ModelDetail;
  products: ProductDetail;
  fabrics: Fabric;
  "fabric-requirements": FabricRequirement;
  patterns: Pattern;
  "tech-cards": { id: number; code: string; garment_model_id: number; version: number; revisions: Revision[] };
  "accessory-categories": AccessoryCategory;
  accessories: Accessory;
  "accessory-requirements": AccessoryRequirement;
  boxes: PackagingBox;
  "packaging-rules": PackagingRule;
};
export type Kind = keyof Records;

// A row is the atomic edit boundary used by the CRM. Sizes and tech-card revisions
// belong to a model or card and are checked and committed with the parent version.
export function list<K extends Kind>(kind: K): Records[K][] {
  return database().prepare("SELECT document FROM production_assortment WHERE kind=? ORDER BY id")
    .all(kind).map(row => JSON.parse(String(row.document)));
}

export function record<K extends Kind>(kind: K, id: number): Records[K] {
  const row = database().prepare("SELECT document FROM production_assortment WHERE kind=? AND id=?").get(kind, id);
  if (!row) throw new RequestError("Связанная запись не найдена. Обновите справочник.", 404);
  return JSON.parse(String(row.document));
}

export function put<K extends Kind>(kind: K, row: Records[K], staff: number) {
  database().prepare(`INSERT INTO production_assortment (kind,id,document,staff_id) VALUES (?,?,?,?)
    ON CONFLICT(kind,id) DO UPDATE SET document=excluded.document,staff_id=excluded.staff_id,changed_at=CURRENT_TIMESTAMP`)
    .run(kind, row.id, JSON.stringify(row), staff);
  return row;
}

// Keep existing IDs and administrator changes. New categories must be added to
// previously seeded databases too, without resetting reservations or models.
function installConstructorCategories() {
  const defaults = [
    ["hoodies", "Худи"], ["zip-hoodies", "Зипки"], ["t-shirts", "Футболки"], ["long-sleeves", "Лонгсливы"],
  ];
  for (const kind of ["model-categories", "product-categories"] as const) {
    const categories = list(kind);
    for (const [code, name] of defaults) {
      const current = categories.find(row => ("code" in row ? row.code : row.slug) === code);
      if (current?.id === 1 && current.name === "Худи на молнии" && current.version === 1) {
        put(kind, { ...current, name, version: current.version + 1 }, 0);
      } else if (!current && !categories.some(row => row.name.toLowerCase() === name.toLowerCase())) {
        const base = { id: nextId(kind), name, version: 1, is_active: true };
        if (kind === "model-categories") put(kind, { ...base, code }, 0);
        else put(kind, { ...base, slug: code, description: null }, 0);
      }
    }
  }
}

export function initAssortment() {
  initDirectory();
  if (process.env.DROPZONE_CDEK_PILOT_BOX !== "1" || (process.env.DROPZONE_CHECKOUT_MODE ?? "demo") !== "demo") return;
  const db = database();
  const installed = db.prepare("SELECT last_id FROM production_reference_sequence WHERE kind='cdek-pilot-box'");
  if (installed.get()) return;
  const installBox = () => {
    if (installed.get()) return;
    const box = list("boxes").find(row => row.code === "CDEK-PILOT") ?? put("boxes", {
      id: nextId("boxes"), version: 1, code: "CDEK-PILOT", name: "СДЭК · одно изделие (пробная)",
      inner_length_cm: "39", inner_width_cm: "29", inner_height_cm: "11", max_items: 1,
      cdek_parcel: { length: 40, width: 30, height: 12, weight: 1000 },
      unit_cost: "0", currency: "RUB", stock_quantity: 0, minimum_stock_quantity: 0,
      photo_media_object_id: null, is_active: true,
    }, 0);
    const rules = list("packaging-rules");
    for (const model of constructorCatalog) {
      if (rules.some(rule => rule.garment_model_id === model.id)) continue;
      put("packaging-rules", { id: nextId("packaging-rules"), version: 1, garment_model_id: model.id,
        box_id: box.id, max_items: 1, priority: 99 }, 0);
    }
    db.prepare("INSERT INTO production_reference_sequence VALUES ('cdek-pilot-box',?)").run(box.id);
  };
  if (db.isTransaction) installBox();
  else transaction(installBox);
}

function initDirectory() {
  const db = database();
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='production_reference_sequence'").get() &&
    db.prepare("SELECT 1 FROM production_reference_sequence WHERE kind='seed' AND last_id>=3").get()) return;
  const install = () => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS production_assortment (
        kind TEXT NOT NULL, id INTEGER NOT NULL, document TEXT NOT NULL CHECK(json_valid(document)),
        staff_id INTEGER NOT NULL, changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(kind,id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS production_library_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT CHECK(id < 1000000), kind TEXT NOT NULL,
        name TEXT NOT NULL, content_type TEXT NOT NULL, sha256 TEXT NOT NULL, bytes BLOB NOT NULL,
        staff_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) STRICT;
      CREATE TABLE IF NOT EXISTS production_reference_sequence (
        kind TEXT PRIMARY KEY, last_id INTEGER NOT NULL
      ) STRICT;
    `);
    const seed = db.prepare("SELECT last_id FROM production_reference_sequence WHERE kind='seed'").get();
    if (seed && Number(seed.last_id) >= 3) return;
    if (seed && Number(seed.last_id) < 2) {
      // Orders without a custom fit use the base width. Older grids started at
      // the slider minimum, which is higher for S–XL. Preserve all IDs and links.
      for (const product of constructorCatalog) {
        const model = record("models", product.id);
        for (const size of model.sizes) {
          if (size.base_width_cm && Number(size.base_width_cm) < Number(size.min_width_cm)) {
            size.min_width_cm = size.base_width_cm;
            size.version = (size.version ?? 1) + 1;
          }
        }
        put("models", { ...model, version: model.version + 1 }, 0);
      }
    }
    if (seed) {
      installConstructorCategories();
      db.exec("UPDATE production_reference_sequence SET last_id=3 WHERE kind='seed'");
      return;
    }
    db.exec("INSERT INTO production_reference_sequence VALUES ('seed',3)");
    const category = { id: 1, version: 1, name: "Худи", is_active: true };
    put("model-categories", { ...category, code: "hoodies" }, 0);
    put("product-categories", { ...category, slug: "hoodies", description: null }, 0);
    installConstructorCategories();
    for (const product of constructorCatalog) {
      const sizes = product.sizes.map((code, index) => {
        const { widthCm, heightCm } = getProductDimensions(product, code);
        const range = getFitRangeForSize(code);
        return { ...emptySize(index), id: product.id * 100 + index, version: 1, code, is_active: true,
          base_price: String(product.price), currency: "RUB", base_length_cm: String(heightCm), base_width_cm: String(widthCm),
          min_height_cm: String(range.length.min), max_height_cm: String(range.length.max),
          min_width_cm: String(Math.min(widthCm, range.width.min)), max_width_cm: String(range.width.max),
          // No length tolerances have been approved for the pilot.
          min_length_cm: String(heightCm), max_length_cm: String(heightCm) };
      });
      put("models", {
        id: product.id, code: `GB-${product.id}`, name: product.title, version: 1, is_active: true,
        description: null, base_size_code: "M", category_id: category.id, fit_model_name: null,
        fit_model_height_cm: null, base_weight_g: null, size_chart_media_object_id: null, sizes,
      }, 0);
      const { tagsText: _, ...base } = emptyPresetEditor();
      put("products", {
        ...base, id: product.id, category_id: category.id, title: product.title, price: product.price, garment_model_id: product.id,
        sizes: product.sizes.join(","), colors: product.variants[0].color || "",
        image_left: product.media_assets[0].url, image_right: product.media_assets[1].url,
        stock_quantity: product.stock_quantity, available_stock_quantity: product.stock_quantity,
        variants: product.variants.map((variant, index) => ({
          ...variant, sku: null, fabric_id: null, garment_size_id: sizes[index].id,
          reserved_quantity: 0, available_stock_quantity: variant.stock_quantity,
          preview_image: null, images: null,
        })),
      }, 0);
    }
  };
  if (db.isTransaction) install();
  else transaction(install);
}

export function nextId(kind: Kind | "size" | "revision" | "variant" | "checkpoint") {
  // Reserve IDs through 999 for the imported pilot models and their variants.
  const row = database().prepare(`INSERT INTO production_reference_sequence (kind,last_id) VALUES (?,1000)
    ON CONFLICT(kind) DO UPDATE SET last_id=last_id+1 RETURNING last_id`).get(kind);
  return Number(row!.last_id);
}

// Checkout subtracts paid and held quantities itself. Never return the already
// discounted amount from the admin view here or the same order will count twice.
export function pilotStock(productId: number, size?: string, color?: string): number | undefined {
  if (!constructorCatalog.some(model => model.id === productId)) return;
  initAssortment();
  const product = record("products", productId);
  return size === undefined ? product.stock_quantity :
    product.variants.filter(row => row.size === size && (!color || buyerColor(row.color_hex) === color))
      .reduce((sum, row) => sum + row.stock_quantity, 0);
}
