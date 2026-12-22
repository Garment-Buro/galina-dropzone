import { garmentColors } from "@/lib/contracts";
import { buyerColor, fabricMatchesColor } from "@/lib/gb-constructor/colors";
import { z } from "zod";
import { employeeStations } from "@/lib/production/adminTypes";
import { categorySlug } from "@/lib/production/categoryEditor";
import { isDeepStrictEqual } from "node:util";
import { isPilotModel } from "@/lib/production/pilotModels";
import { withAvailability } from "../batches";
import { buildModelPayload, toModelEditor, MODEL_SIZE_LIMIT } from "@/lib/production/modelEditor";
import { PRESET_VARIANT_LIMIT } from "@/lib/production/presetEditor";
import { patternSlot } from "@/lib/production/patternDirectory";
import { validPatternGeometry } from "@/lib/production/patternEditor";
import { database } from "../db";
import { RequestError } from "../errors";
import { parcelSchema } from "../cdek-parcels";
import { list, record, nextId, put, type Records, type Kind, type Revision } from "./assortment-store";

const id = z.int().positive().max(2147483647);
const amount = z.number().nonnegative().max(1e9);
const stock = z.int().nonnegative().max(1e8);
const money = amount.refine(n => Math.abs(Math.round(n * 100) - n * 100) < 0.00001);
const decimal = z.union([z.number(), z.string().regex(/^\d{1,9}(\.\d{1,3})?$/)]).transform(Number)
  .pipe(amount).transform(n => String(n));
const positive = decimal.refine(n => Number(n) > 0);
const dimension = positive.refine(n => Number(n) <= 10000 && /^\d+(\.\d{1,2})?$/.test(n));
const title = z.string().trim().min(1).max(180);
const code = z.string().trim().min(1).max(96);
const text = z.string().trim().max(4000).nullable();
const flag = z.boolean();
const currency = z.literal("RUB");
const color = z.string().regex(/^#[0-9a-f]{6}$/i).nullable();
const common = { name: title, is_active: flag };
const base = { ...common, code };
const inventory = {
  ...base, unit_cost: money.transform(String), currency, stock_quantity: stock, minimum_stock_quantity: stock,
  photo_media_object_id: id.nullable(),
};
const size = z.object({
  code, sort_order: stock, base_price: decimal, currency, allow_standard_sleeve: flag, allow_height_sleeve: flag,
  base_length_cm: dimension.nullable(), base_width_cm: dimension.nullable(),
  min_height_cm: dimension.nullable(), max_height_cm: dimension.nullable(),
  min_width_cm: dimension.nullable(), max_width_cm: dimension.nullable(),
  min_length_cm: dimension.nullable(), max_length_cm: dimension.nullable(),
  min_sleeve_length_cm: dimension.nullable(), max_sleeve_length_cm: dimension.nullable(),
  extra_width_price_per_cm: decimal.nullable(),
});
const mediaPath = z.string().max(8192).refine(raw => !raw || raw.split(",").every(url =>
  /^\/api\/production\/admin\/assortment\/media\/public\/\d+$/.test(url) ||
  /^\/gb-constructor\/models\/[a-z0-9_-]+\.(?:png|webp|jpe?g)$/.test(url))).nullable();
const product = z.object({
  title, preset_source: z.literal("garment_buro"), tags: z.array(code).max(100),
  slug: z.string().trim().regex(/^[\p{L}\p{N}_-]{1,150}$/u).nullable(),
  category_id: id.nullable(), garment_model_id: id, price: money, old_price: money.nullable(),
  description: text, composition: text, model_info: text, sizes: z.string().max(1000), colors: z.string().max(1000),
  is_active: flag, type: code, weight: amount, height: amount, length: amount, width: amount, stock_quantity: stock,
  video_src: mediaPath, image_left: mediaPath, image_right: mediaPath, gallery_images: mediaPath,
  size_chart_img_1: mediaPath, size_chart_img_2: mediaPath, desktop_video: mediaPath, desktop_video_poster: mediaPath,
  desktop_card_images: mediaPath, desktop_slider_images: mediaPath, mobile_card_image: mediaPath,
  mobile_video_poster: mediaPath, mobile_slider_images: mediaPath, mobile_product_slider_images: mediaPath,
  mobile_size_chart_first: mediaPath,
  variants: z.array(z.object({
    id: id.optional(), size: text, garment_size_id: id.nullable(), fabric_id: id.nullable(),
    color: text, color_hex: color, stock_quantity: stock, width_cm: amount.nullable(), height_cm: amount.nullable(),
    preview_image: mediaPath, images: mediaPath,
  })).max(PRESET_VARIANT_LIMIT),
});
const revision = z.object({
  name: title, description: text, checkpoints: z.array(z.object({
    position: id, stage_code: z.enum(employeeStations), role_code: z.enum(employeeStations),
    name: title, description: text, standard_minutes: positive.nullable(), labor_cost: money.transform(String), currency,
  })).min(1).max(200),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new RequestError("Проверьте заполнение полей, диапазоны мерок и формат чисел.", 422);
  return result.data;
}

function conflict(message = "Запись уже была изменена. Обновите список перед сохранением."): never {
  throw new RequestError(message, 409);
}

function checkMedia(mediaId: number | null, kind = "public") {
  if (mediaId && !database().prepare("SELECT 1 FROM production_library_files WHERE kind=? AND id=?").get(kind, mediaId))
    throw new RequestError("Не удалось найти файл. Загрузите его ещё раз.");
}

function modelSize(modelId: number, sizeId: number) {
  const model = record("models", modelId);
  const size = model.sizes.find(s => s.id === sizeId && s.is_active);
  if (!size) throw new RequestError("В этой модели нет выбранного размера.");
  return size as typeof size & { id: number; version: number; is_active: boolean };
}

function checkActivePatterns(modelId: number, sizes: Records["models"]["sizes"]) {
  for (const pattern of list("patterns").filter(row => row.garment_model_id === modelId && row.is_active)) {
    const size = sizes.find(row => row.id === pattern.garment_size_id);
    if (!size?.id || !size.is_active || !validPatternGeometry(pattern, {
      ...size, id: size.id, version: size.version ?? 1, is_active: size.is_active,
    })) conflict("Сначала обновите связанные лекала или снимите их с публикации.");
  }
}

function saveModel(input: unknown, key: { id: number; version: number }, staff: number) {
  const data = parse(z.object({
    ...base, category_id: id.nullable(), description: text, base_size_code: text, fit_model_name: text,
    fit_model_height_cm: dimension.nullable(), base_weight_g: positive.nullable(), size_chart_media_object_id: id.nullable(),
    sizes: z.array(size).min(1).max(MODEL_SIZE_LIMIT),
  }), input);
  if (data.category_id && !record("model-categories", data.category_id).is_active)
    throw new RequestError("Выберите активную категорию модели.");
  checkMedia(data.size_chart_media_object_id);
  const current = key.version > 1 ? record("models", key.id) : null;
  if (current && isPilotModel(key.id)) {
    const source = buildModelPayload(toModelEditor(current));
    const ranges = data.sizes.map(({ min_length_cm, max_length_cm, min_height_cm, max_height_cm }) =>
      ({ min_length_cm, max_length_cm, min_height_cm, max_height_cm }));
    const expected = source.sizes.map((row, i) => ({ ...row, ...ranges[i] }));
    if (!data.is_active || data.name !== source.name || data.code !== source.code || data.base_size_code !== source.base_size_code ||
      !isDeepStrictEqual(data.sizes, expected)) throw new RequestError("Параметры базовой модели витрины защищены.", 409);
    const sizes = current.sizes.map((row, i) => {
      if (isDeepStrictEqual(source.sizes[i], expected[i])) return row;
      const limits = ranges[i];
      const min = Number(limits.min_length_cm), max = Number(limits.max_length_cm);
      const from = Number(limits.min_height_cm), to = Number(limits.max_height_cm);
      const base = Number(row.base_length_cm);
      if (!(Number.isInteger(min) && Number.isInteger(max) && min > 0 && min < max && min <= base && base <= max && max <= 1000 &&
            Number.isInteger(from) && Number.isInteger(to) && from > 0 && from < to && to <= 1000))
        throw new RequestError(`${row.code} · укажите возрастающие диапазоны длины и роста в целых сантиметрах. Базовая длина должна входить в диапазон.`, 422);
      return { ...row, ...limits, version: (row.version ?? 1) + 1 };
    });
    checkActivePatterns(key.id, sizes);
    return put("models", { ...data, ...key, sizes }, staff);
  }
  const previous = current?.sizes ?? [];
  const seen = new Set<string>();
  const sizes = data.sizes.map((value, index) => {
    const code = value.code.toLowerCase();
    if (seen.has(code)) throw new RequestError("В модели повторяется код размера.");
    seen.add(code);
    if (data.code.toLowerCase() === "rhinestone-denim" && (value.allow_height_sleeve || !value.allow_standard_sleeve))
      throw new RequestError("Для джинсов используется базовый крой без рукава.");
    if (!value.allow_height_sleeve && !value.allow_standard_sleeve) throw new RequestError("Укажите вариант рукава.");
    for (const axis of ["length", "width", "height", "sleeve_length"] as const) {
      const min = value[`min_${axis}_cm`];
      const max = value[`max_${axis}_cm`];
      if (min && max && Number(min) > Number(max)) throw new RequestError("Минимум мерки превышает максимум.");
    }
    const original = previous.find(row => row.code.toLowerCase() === code);
    return { ...value, id: original?.id ?? nextId("size"), is_active: true,
      sort_order: index, version: (original?.version ?? 0) + 1 };
  });
  if (!data.base_size_code || !seen.has(data.base_size_code.toLowerCase())) throw new RequestError("Выберите базовый размер модели.");
  // Reordering a grid must preserve existing pattern and SKU links. A rename is
  // a replacement size, so reject it if a preset or active pattern still uses it.
  checkActivePatterns(key.id, sizes);
  for (const product of list("products").filter(row => row.garment_model_id === key.id)) {
    if (product.variants.some(v => v.garment_size_id && !sizes.some(row => row.id === v.garment_size_id)))
      conflict("Размер ещё используется в пресете.");
  }
  return put("models", { ...data, ...key, sizes }, staff);
}

function saveProduct(input: unknown, key: { id: number; version: number }, staff: number) {
  if (isPilotModel(key.id)) throw new RequestError("Управляйте цветами, тканями и остатками основы через форму остатков.", 409);
  const data = parse(product, input);
  record("models", data.garment_model_id);
  if (data.category_id && !record("product-categories", data.category_id).is_active)
    throw new RequestError("Выберите активную категорию пресета.");
  const previous = key.version > 1 ? record("products", key.id).variants : [];
  const seen = new Set<number>();
  const variants = data.variants.map(value => {
    const original = previous.find(v => v.id === value.id);
    if (value.id && (!original || seen.has(value.id))) throw new RequestError("Вариант не относится к пресету или указан дважды.");
    if (value.id) seen.add(value.id);
    const size = value.garment_size_id ? modelSize(data.garment_model_id, value.garment_size_id) : null;
    const fabric = value.fabric_id ? record("fabrics", value.fabric_id) : null;
    return {
      ...value, id: original?.id ?? nextId("variant"), sku: original?.sku ?? null,
      size: size?.code ?? value.size, color: fabric?.color_name ?? value.color, color_hex: fabric?.color_hex ?? value.color_hex,
      reserved_quantity: 0, available_stock_quantity: value.stock_quantity,
    };
  });
  const total = variants.length ? variants.reduce((acc, row) => acc + row.stock_quantity, 0) : data.stock_quantity;
  return put("products", { ...data, ...key, variants, stock_quantity: total, reserved_quantity: 0, available_stock_quantity: total }, staff);
}

const pilotImage = z.string().regex(/^\/api\/production\/admin\/assortment\/media\/public\/[1-9]\d{0,5}$/);
// Existing pilot SKU IDs, colours, imagery, prices and size mappings stay immutable.
// A new colour requires two real photos, a shop colour and explicit stock per size.
// Recheck paid orders and live reservations after the administrator opens the dialog.
export function savePilotStock(productId: number, input: unknown, staff: number) {
  if (!isPilotModel(productId)) throw new RequestError("Неизвестный пресет витрины.", 404);
  const current = record("products", productId);
  const data = parse(z.object({
    expected_version: id, variants: z.array(z.object({ id, stock_quantity: stock }).strict()).length(current.variants.length),
    constructor_fabrics: z.array(z.object({ color: title, ids: z.array(id).max(100) })).max(garmentColors.length).optional(),
    new_color: z.object({
      color: title, front: pilotImage, back: pilotImage,
      sizes: z.array(z.object({ size: title, stock_quantity: stock })).max(MODEL_SIZE_LIMIT),
    }).strict().optional(),
  }).strict(), input);
  if (data.expected_version !== current.version) conflict();
  const live = withAvailability(current);
  const variants = current.variants.map((row, i) => {
    const replacement = data.variants.find(v => v.id === row.id);
    if (!replacement) throw new RequestError("Проверьте набор размеров.");
    if (replacement.stock_quantity < live.variants[i].reserved_quantity)
      conflict(`Для размера ${row.size} уже оплачено или зарезервировано ${live.variants[i].reserved_quantity} шт.`);
    return { ...row, stock_quantity: replacement.stock_quantity, available_stock_quantity: replacement.stock_quantity };
  });
  const addition = data.new_color;
  if (addition) {
    const color = garmentColors.find(c => c.id === addition.color);
    if (!color || variants.some(row => buyerColor(row.color_hex) === color.id))
      throw new RequestError("Этот цвет уже добавлен или недоступен.");
    if (addition.front === addition.back) throw new RequestError("Нужны два разных ракурса основы.");
    const urls = [addition.front, addition.back].map(path => {
      const mediaId = Number(path.split("/").at(-1));
      checkMedia(mediaId);
      return "/api/constructor/model/" + mediaId;
    });
    const grid = record("models", productId).sizes.filter(row => row.is_active);
    if (grid.length !== addition.sizes.length) throw new RequestError("Укажите запас для каждого размера.");
    for (const size of grid) {
      const entry = addition.sizes.find(row => row.size === size.code);
      if (!entry || !size.id) throw new RequestError("Проверьте размерную сетку нового цвета.");
      variants.push({
        id: nextId("variant"), sku: null, garment_size_id: size.id, fabric_id: null,
        color: color.name, color_hex: color.hex, size: size.code,
        stock_quantity: entry.stock_quantity, reserved_quantity: 0, available_stock_quantity: entry.stock_quantity,
        width_cm: null, height_cm: null, preview_image: urls[0], images: urls.join(","),
      });
    }
  }
  const fabrics = data.constructor_fabrics ?? current.constructor_fabrics ?? [];
  const colors = new Set(variants.map(row => row.color));
  const configured = new Set<string>();
  for (const { color, ids } of fabrics) {
    if (!colors.has(color) || configured.has(color) || new Set(ids).size !== ids.length)
      throw new RequestError("Проверьте цвета и список тканей.");
    configured.add(color);
    for (const id of ids) {
      const fabric = record("fabrics", id);
      if (!fabric.is_active || !fabricMatchesColor(fabric, color))
        throw new RequestError("Выберите активную ткань нужного цвета.");
    }
  }
  const total = variants.reduce((sum, row) => sum + row.stock_quantity, 0);
  const saved = put("products", { ...current, version: current.version + 1, variants,
    colors: [...colors].join(","), constructor_fabrics: fabrics.filter(row => row.ids.length),
    stock_quantity: total, available_stock_quantity: total }, staff);
  return withAvailability(saved);
}

function saveRevision(card: Records["tech-cards"], input: unknown, staff: number) {
  if (card.revisions.some(r => r.status === "draft")) conflict("Опубликуйте уже созданный черновик.");
  const value = parse(revision, input);
  const row: Revision = {
    id: nextId("revision"), revision_number: card.revisions.length + 1, status: "draft",
    name_snapshot: value.name, description_snapshot: value.description,
    checkpoints: value.checkpoints.map((step, index) => ({ ...step, position: index + 1, id: nextId("checkpoint") })),
  };
  return put("tech-cards", { ...card, revisions: [...card.revisions, row], version: card.version + 1 }, staff);
}

export function saveTechCard(path: string[], input: unknown, staff: number) {
  if (path[0] === "models" && path[2] === "tech-cards" && path.length === 3) {
    const body = parse(z.object({ code, revision: z.unknown() }), input);
    const model = record("models", Number(path[1]));
    if (list("tech-cards").some(c => c.garment_model_id === model.id || c.code.toLowerCase() === body.code.toLowerCase()))
      conflict("У модели уже есть техкарта или код занят.");
    return saveRevision({ id: nextId("tech-cards"), code: body.code, garment_model_id: model.id, version: 0, revisions: [] }, body.revision, staff);
  }
  if (path[0] !== "tech-cards" || path[2] !== "revisions") return null;
  const card = record("tech-cards", Number(path[1]));
  const last = card.revisions.at(-1)!;
  if (path.length === 3) {
    const body = parse(z.object({ expected_latest_revision: id, revision: z.unknown() }), input);
    if (body.expected_latest_revision !== last.revision_number) conflict();
    return saveRevision(card, body.revision, staff);
  }
  if (path.length !== 5 || path[4] !== "publish") return null;
  if (last.status !== "draft" || last.revision_number !== Number(path[3])) conflict();
  for (const row of card.revisions) if (row.status === "published") row.status = "archived";
  last.status = "published";
  card.version++;
  return put("tech-cards", card, staff);
}

// Called under BEGIN IMMEDIATE. Version checks and all cross-reference checks run
// inside the same transaction, including model sizes and publication of a revision.
export function saveRecord(kind: Kind, target: number | null, input: unknown, staff: number) {
  const previous = target ? record(kind, target) : null;
  const body = parse(z.object({ expected_version: id.optional(), code: code.optional(), slug: text.optional() }), input);
  if (previous ? previous.version !== body.expected_version : body.expected_version !== undefined) conflict();
  const key = { id: previous?.id ?? nextId(kind), version: (previous?.version ?? 0) + 1 };
  const duplicate = list(kind).some(row => row.id !== target && (
    ("code" in row && row.code.toLowerCase() === body.code?.toLowerCase()) ||
    ("slug" in row && row.slug && row.slug.toLowerCase() === body.slug?.toLowerCase())
  ));
  if (duplicate) conflict("Запись с таким кодом или адресом уже существует.");
  switch (kind) {
    case "model-categories": {
      const data = parse(z.object(common), input);
      const keyCode = categorySlug(data.name) || `category-${key.id}`;
      if (list(kind).some(c => c.id !== target && c.code === keyCode)) conflict("Категория уже есть.");
      return put(kind, { ...data, ...key, code: keyCode }, staff);
    }
    case "product-categories":
      return put(kind, { ...parse(z.object({ ...common, slug: code, description: text }), input), ...key }, staff);
    case "models": return saveModel(input, key, staff);
    case "products": return saveProduct(input, key, staff);
    case "accessory-categories":
      return put(kind, { ...parse(z.object({ ...base, description: text }), input), ...key }, staff);
    case "accessories": {
      const data = parse(z.object({ ...inventory, category_id: id }), input);
      record("accessory-categories", data.category_id);
      checkMedia(data.photo_media_object_id);
      return put(kind, { ...data, ...key }, staff);
    }
    case "boxes": {
      const data = parse(z.object({ ...inventory, inner_length_cm: dimension, inner_width_cm: dimension, inner_height_cm: dimension,
        max_items: id, cdek_parcel: parcelSchema.nullish() }), input);
      if (data.cdek_parcel === undefined && target) data.cdek_parcel = record("boxes", target).cdek_parcel;
      const parcel = data.cdek_parcel;
      if (parcel && (parcel.length < Number(data.inner_length_cm) || parcel.width < Number(data.inner_width_cm) ||
        parcel.height < Number(data.inner_height_cm))) {
        throw new RequestError("Наружные размеры отправления не могут быть меньше внутренних размеров коробки.", 422);
      }
      checkMedia(data.photo_media_object_id);
      if (list("packaging-rules").some(r => r.box_id === target && r.max_items > data.max_items))
        conflict("Вместимость меньше действующего правила упаковки.");
      return put(kind, { ...data, ...key }, staff);
    }
    case "fabrics": {
      const data = parse(z.object({
        ...base, currency, color_hex: color, color_name: title, material_type: text,
        density_gsm: positive.nullable(), width_cm: dimension, minimum_stock_meters: decimal, on_hand_meters: decimal.optional(),
        cost_per_kg: decimal.nullable(), cost_per_meter: decimal.nullable(),
      }), input);
      const previous = target ? record(kind, target).balance : null;
      const { on_hand_meters = previous?.on_hand_meters ?? "0", ...fabric } = data;
      const reserved_meters = previous?.reserved_meters ?? "0";
      const available = Number(on_hand_meters) - Number(reserved_meters);
      if (available < 0) conflict("Запас ткани меньше резерва.");
      const balance = { on_hand_meters, reserved_meters, available_meters: available.toFixed(3),
        updated_at: new Date().toISOString(), version: (previous?.version ?? 0) + 1 };
      return put(kind, { ...fabric, ...key, balance }, staff);
    }
    case "fabric-requirements": {
      const data = parse(z.object({ garment_model_id: id, fabric_id: id, meters_per_unit: positive,
        waste_percent: z.number().min(0).max(100).transform(String), is_primary: flag }), input);
      record("models", data.garment_model_id);
      record("fabrics", data.fabric_id);
      if (list(kind).some(row => row.id !== target && row.garment_model_id === data.garment_model_id
        && (row.fabric_id === data.fabric_id || row.is_primary && data.is_primary))) conflict("Проверьте повторную привязку или выбор основной ткани.");
      return put(kind, { ...data, ...key }, staff);
    }
    case "accessory-requirements": {
      const data = parse(z.object({ garment_model_id: id, accessory_id: id, quantity_per_unit: positive, is_optional: flag, notes: text }), input);
      record("models", data.garment_model_id);
      record("accessories", data.accessory_id);
      if (list(kind).some(r => r.id !== target && r.garment_model_id === data.garment_model_id && r.accessory_id === data.accessory_id))
        conflict("Фурнитура уже привязана к модели.");
      return put(kind, { ...data, ...key }, staff);
    }
    case "packaging-rules": {
      const data = parse(z.object({ garment_model_id: id, box_id: id, max_items: id, priority: stock }), input);
      record("models", data.garment_model_id);
      const box = record("boxes", data.box_id);
      if (data.max_items > box.max_items) throw new RequestError("Вместимость коробки меньше указанного количества.");
      if (list(kind).some(r => r.id !== target && r.garment_model_id === data.garment_model_id && r.box_id === data.box_id))
        conflict("Это правило упаковки уже существует.");
      return put(kind, { ...data, ...key }, staff);
    }
    case "patterns": {
      const data = parse(z.object({ ...base, garment_model_id: id, garment_size_id: id, media_object_id: id,
        min_height_cm: dimension.nullish(), max_height_cm: dimension.nullish(),
        sleeve_variant: z.enum(["standard", "height"]), width_cm: dimension, length_cm: dimension }), input);
      const size = modelSize(data.garment_model_id, data.garment_size_id);
      if ((data.is_active || !target) && !validPatternGeometry(data, size))
        throw new RequestError("Проверьте мерки и диапазон роста. Для рукава по росту укажите обе границы.");
      checkMedia(data.media_object_id, "pattern");
      const grid_key = patternSlot(data.width_cm, data.length_cm, data.sleeve_variant);
      // Height bands are inclusive. An unrestricted standard pattern occupies
      // the entire slot and must be narrowed before adding a second file.
      if (data.is_active && list(kind).some(row => row.id !== target && row.garment_size_id === data.garment_size_id &&
        row.grid_key === grid_key && row.is_active &&
        Number(row.min_height_cm ?? 0) <= Number(data.max_height_cm ?? Infinity) &&
        Number(data.min_height_cm ?? 0) <= Number(row.max_height_cm ?? Infinity)))
        conflict("Для выбранных мерок уже есть лекало. Диапазоны роста не должны пересекаться.");
      return put(kind, { ...data, ...key, grid_key }, staff);
    }
    default: throw new RequestError("Раздел недоступен.", 404);
  }
}
