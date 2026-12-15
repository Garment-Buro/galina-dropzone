import { test, expect } from "@playwright/test";
import { NextRequest } from "next/server";
import { readModelDetail, readModelPage, readFabricPage, readRequirementPage } from "../lib/production/referenceDirectory";
import { readAccessoryPage, readBoxPage, readPackagingRulePage, readAccessoryRequirementPage } from "../lib/production/stockDirectory";
import { readCategoryPage } from "../lib/production/categoryDirectory";
import { readPatternCoverage, readPatternFiles, readPatternModels } from "../lib/production/patternDirectory";
import { readTechCardPage, readTechCardSource } from "../lib/production/techDirectory";
import { bindCatalogModel, buildModelPayload, emptyModel, toModelEditor } from "../lib/production/modelEditor";
import { changePatternGeometry, patternForm, patternWrite } from "../lib/production/patternEditor";
import { models } from "../lib/catalog";
import { emptyPresetEditor, buildPresetPayload } from "../lib/production/presetEditor";
import { readCatalogAdminPage } from "../lib/products/adminCatalog";
import { readEditorModel, readPresetDetail, readSizeOptions } from "../lib/products/editorReads";
import { assortment, productionReferences, referenceFile } from "../lib/server/production/assortment";
import { database } from "../lib/server/db";
import { productBatch, requireBatchStock } from "../lib/server/batches";

const initialDbPath = process.env.DROPZONE_DB_PATH;
let testDatabaseOpened = false;
test.beforeEach(({}, info) => {
  // Exercise the real SQLite handlers and UI readers without using the development server's database.
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  process.env.DROPZONE_DB_PATH = info.outputPath("assortment.sqlite");
  testDatabaseOpened = true;
});

test.afterEach(() => {
  if (!testDatabaseOpened) return;
  testDatabaseOpened = false;
  if (initialDbPath == null) delete process.env.DROPZONE_DB_PATH;
  else process.env.DROPZONE_DB_PATH = initialDbPath;
  globalThis.galinaDropzoneDatabase?.close();
  globalThis.galinaDropzoneDatabase = undefined;
});

async function request(path: string, method = "GET", data?: object) {
  const request = new NextRequest(`http://localhost/api/production/admin/assortment/${path}`, {
    method, body: data instanceof FormData ? data : JSON.stringify(data),
  });
  const result = await assortment(request, request.nextUrl.pathname.split("/").slice(3), 9);
  if (!result) throw new Error("Справочник не найден");
  return result.json();
}

test("Модель сохраняет размеры, защищена от параллельной правки и связана с пресетом", async () => {
  const models = readModelPage(await request("directory/models?limit=2"));
  expect(models.items).toHaveLength(2);
  expect(readModelPage(await request(`directory/models?limit=2&cursor=${models.next_cursor}`)).items).toHaveLength(1);
  const model = readModelDetail(await request("models/6"));
  const category = await request("model-categories", "POST", { name: "Худи", is_active: true });
  const payload = buildModelPayload({ ...toModelEditor(model), category_id: category.id });
  const saved = readModelDetail(await request("models/6", "PUT", payload));
  expect(saved.sizes[0].id).toBe(model.sizes[0].id);
  await expect(request("models/6", "PUT", payload)).rejects.toMatchObject({ status: 409 });
  expect(readCategoryPage(await request("directory/categories/model-categories")).items.find(row => row.id === category.id)?.item_count).toBe(1);
  const page = readCatalogAdminPage(await request("products?source=garment_buro"));
  expect(page.items).toHaveLength(3);
  const sizeId = saved.sizes[0].id!;
  readEditorModel(await request(`editor-options/models/6?selected_size_ids=${sizeId}`), 6, [sizeId]);
  expect(readSizeOptions(await request("editor-options/sizes?model_id=6"), {}).items).toHaveLength(5);
  const current = readPresetDetail(await request("products/6"), 6);
  await expect(request("products/6", "PUT", buildPresetPayload({ ...current, price: 1, tagsText: "" }))).rejects.toMatchObject({ status: 409 });
  await expect(request("products/6?version=1", "DELETE")).rejects.toMatchObject({ status: 409 });
  await expect(request("models/6", "PUT", { ...payload, expected_version: saved.version, is_active: false })).rejects.toMatchObject({ status: 409 });
  const added = await request("products", "POST", buildPresetPayload({
    ...emptyPresetEditor(), title: "Новый пресет", price: 3500, garment_model_id: 6,
  }));
  const created = readPresetDetail(added, added.id);
  await request(`products/${added.id}`, "PUT", buildPresetPayload({ ...created, tagsText: "худи" }));
  await expect(request(`products/${added.id}?version=1`, "DELETE")).rejects.toMatchObject({ status: 409 });
  await request(`products/${added.id}?version=2`, "DELETE");
  expect(readCatalogAdminPage(await request("products")).items).toHaveLength(3);
});

test("Лекала входят в техкарту нужного размера, черновик не подменяет опубликованную версию", async () => {
  const card = await request("models/7/tech-cards", "POST", { code: "TK-1", revision: {
    name: "Подготовка худи", description: null, checkpoints: [
      { name: "Проверка размеров", position: 1, stage_code: "cut", role_code: "cut", currency: "RUB",
        standard_minutes: 20, labor_cost: 250, description: null },
    ],
  } });
  expect(readTechCardPage(await request("directory/tech-cards")).items[0].draft_revision_number).toBe(1);
  expect(productionReferences("garment-buro-7", "XS").cards).toHaveLength(0);
  await request(`tech-cards/${card.id}/revisions/1/publish`, "POST", {});
  const source = readTechCardSource(await request(`tech-cards/${card.id}/revision-source`), card.id);
  await request(`tech-cards/${card.id}/revisions`, "POST", { expected_latest_revision: 1,
    revision: { name: "Черновик", description: null, checkpoints: [{ ...source.source!.checkpoints[0], standard_minutes: 30, labor_cost: 300 }] },
  });
  const grid = readPatternCoverage(await request("models/7/pattern-coverage"));
  const file = new FormData();
  const bytes = "%PDF-1.6\n%%EOF";
  file.append("file", new File([bytes], "Лекало.pdf", {type: "application/pdf"}));
  await expect(request("media/public", "POST", file)).rejects.toThrow("Загрузите JPEG");
  const media = await request("media/pattern", "POST", file);
  const layer = {
    garment_model_id: 7, garment_size_id: grid.size!.id, media_object_id: media.id,
    code: "PAT-7", name: "Стандарт", is_active: true, sleeve_variant: "standard",
    width_cm: grid.width_values[0], length_cm: grid.length_values[0],
  };
  await request("patterns", "POST", layer);
  await expect(request("patterns", "POST", { ...layer, code: "PAT-8" })).rejects.toMatchObject({ status: 409 });
  expect(readPatternModels(await request("directory/pattern-models?model_id=7")).items[0].uploaded_count).toBe(1);
  expect(readPatternCoverage(await request("models/7/pattern-coverage")).items).toHaveLength(1);
  expect(readPatternFiles(await request("directory/patterns?model_id=7")).items).toHaveLength(1);
  const fit = { widthCm: 64, garmentLengthCm: 74, heightCm: null, sleeveMode: "standard" } as const;
  const references = productionReferences("garment-buro-7", "XS", fit);
  expect(references.cards[0].name).toBe("Подготовка худи");
  expect(references.files[0].card_id).toBe(references.cards[0].id);
  expect(references.files[0].id).toBeLessThan(1_000_000);
  expect(Buffer.from(referenceFile(media.id)!.bytes).toString()).toBe(bytes);
  expect(references.patternWarning).toBeNull();
  expect(productionReferences("garment-buro-7", "M", fit).files).toHaveLength(0);
  expect(productionReferences("garment-buro-6", "XS", fit).files).toHaveLength(0);
  expect(database().prepare("SELECT COUNT(*) AS n FROM production_library_files").get()?.n).toBe(1);
});

async function uploadPattern(name: string) {
  const form = new FormData();
  form.append("file", new File([`%PDF-1.6\n${name}\n%%EOF`], name + ".pdf", { type: "application/pdf" }));
  return Number((await request("media/pattern", "POST", form)).id);
}

test("Лекало совпадает с шириной, длиной, ростом и вариантом рукава, диапазоны не пересекаются", async () => {
  const context = readPatternCoverage(await request("models/7/pattern-coverage"));
  expect(context.width_values).toEqual(["64", "65", "66", "67", "68", "69"]);
  const model = "garment-buro-7";
  const source = patternForm(context, { width: "65", length: "74", variant: "height" });
  const standard = await uploadPattern("standard");
  const short = await uploadPattern("short");
  const tall = await uploadPattern("tall");
  const pattern = (media: number, min: string | null, max: string | null) => patternWrite({
    ...changePatternGeometry(source, context, { min_height_cm: min, max_height_cm: max }),
    media_object_id: media,
  });
  await expect(request("patterns", "POST", pattern(short, null, null))).rejects.toThrow("рост");
  await expect(request("patterns", "POST", pattern(short, "152", "164"))).rejects.toThrow("рост");
  await request("patterns", "POST", pattern(short, "154", "164"));
  expect(readPatternCoverage(await request("models/7/pattern-coverage")).uploaded_count).toBe(0);
  await expect(request("patterns", "POST", pattern(tall, "164", "178"))).rejects.toMatchObject({ status: 409 });
  const longer = await request("patterns", "POST", pattern(tall, "165", "178"));
  await request("patterns", "POST", patternWrite({
    ...changePatternGeometry(source, context, { sleeve_variant: "standard" }), media_object_id: standard,
  }));
  const grid = readPatternCoverage(await request("models/7/pattern-coverage"));
  expect(grid.items).toHaveLength(3);
  expect(grid.uploaded_count).toBe(2);
  const fit = { widthCm: 65, garmentLengthCm: 74, heightCm: 164, sleeveMode: "height" } as const;
  expect(productionReferences(model, "XS", fit).files.map(row => row.id)).toEqual([short]);
  expect(productionReferences(model, "XS", { ...fit, heightCm: 165 }).files.map(row => row.id)).toEqual([tall]);
  expect(productionReferences(model, "XS", { ...fit, sleeveMode: "standard" }).files.map(row => row.id)).toEqual([standard]);
  for (const mismatch of [{ widthCm: 66 }, { garmentLengthCm: 76 }, { heightCm: null }, { heightCm: 179 }]) {
    const result = productionReferences(model, "XS", { ...fit, ...mismatch });
    expect(result.files).toHaveLength(0);
    expect(result.patternWarning).toBeTruthy();
  }
  await request(`patterns/${longer.id}`, "PUT", { ...longer, expected_version: longer.version, is_active: false });
  expect(productionReferences(model, "XS", { ...fit, heightCm: 165 }).patternWarning).toContain("рост 165");
  expect(productionReferences(model, "XS").files).toEqual([]);
});

test("Обычные товары витрины привязываются по коду, джинсы используют лекало без рукава", async () => {
  for (const product of models) {
    const fit = { widthCm: 68, garmentLengthCm: 78, heightCm: 176, sleeveMode: product.id === "rhinestone-denim" ? null : "standard" as const };
    expect(productionReferences(product.id, "M", fit).patternWarning).toContain(product.id);
    const payload = buildModelPayload(bindCatalogModel(emptyModel(), product));
    const model = readModelDetail(await request("models", "POST", { ...payload, category_id: 1 }));
    expect(model.code).toBe(product.id.toUpperCase());
    await expect(request("models", "POST", { ...payload, code: product.id })).rejects.toMatchObject({ status: 409 });
    const size = model.sizes.find(s => s.code === "M")!;
    const context = readPatternCoverage(await request(`models/${model.id}/pattern-coverage?size_id=${size.id}`));
    expect(context.size?.allow_height_sleeve).toBe(product.id !== "rhinestone-denim");
    const media = await uploadPattern(product.id);
    const pattern = patternWrite({ ...patternForm(context), media_object_id: media });
    await request("patterns", "POST", pattern);
    expect(productionReferences(product.id, "M", fit).files.map(row => row.id)).toEqual([media]);
    expect(productionReferences(`garment-buro-${model.id}`, "M", fit).files).toEqual([]);
    if (product.id === "rhinestone-denim") {
      expect(productionReferences(product.id, "M", { ...fit, sleeveMode: "height" }).files).toEqual([]);
      expect(productionReferences(product.id, "M", fit).files[0].name).toContain("без рукава");
    }
  }
});

test("Старая сетка расширяется до базовой ширины без повторного импорта моделей", async () => {
  const before = readModelDetail(await request("models/7"));
  const size = before.sizes.find(s => s.code === "M")!;
  size.min_width_cm = "72";
  const db = database();
  db.prepare("UPDATE production_assortment SET document=? WHERE kind='models' AND id=7").run(JSON.stringify(before));
  db.prepare("UPDATE production_reference_sequence SET last_id=1 WHERE kind='seed'").run();
  const grid = readPatternCoverage(await request(`models/7/pattern-coverage?size_id=${size.id}`));
  expect(grid.width_values).toEqual(["68", "69", "70", "71", "72", "73"]);
  const after = readModelDetail(await request("models/7"));
  expect(after.version).toBe(before.version + 1);
  expect(after.sizes.map(s => s.id)).toEqual(before.sizes.map(s => s.id));
  const media = await uploadPattern("base");
  await request("patterns", "POST", patternWrite({ ...patternForm(grid), media_object_id: media }));
  const fit = { widthCm: 68, garmentLengthCm: 78, heightCm: null, sleeveMode: "standard" } as const;
  expect(productionReferences("garment-buro-7", "M", fit).files.map(row => row.id)).toEqual([media]);
});

test("Склад связывает ткань, фурнитуру и упаковку с моделью", async () => {
  const stock = { unit_cost: 10, currency: "RUB", stock_quantity: 3, minimum_stock_quantity: 4, photo_media_object_id: null, is_active: true };
  const box = await request("boxes", "POST", { ...stock, name: "Подарочная", code: "BOX",
    inner_width_cm: 40, inner_height_cm: 5, inner_length_cm: 35, max_items: 3 });
  expect(readBoxPage(await request("directory/boxes?stock=low")).items[0].name).toBe("Подарочная");
  const packaging = { garment_model_id: 6, box_id: box.id, max_items: 2, priority: 1 };
  await request("packaging-rules", "POST", packaging);
  await expect(request("packaging-rules", "POST", { ...packaging, max_items: 4 })).rejects.toThrow("Вместимость");
  expect(readPackagingRulePage(await request("directory/packaging-rules")).items[0].box_capacity).toBe(3);
  const fabric = await request("fabrics", "POST", {
    name: "Футер", code: "FAB", color_hex: "#000000", color_name: "Чёрный", width_cm: 170, material_type: "Хлопок",
    density_gsm: 350, minimum_stock_meters: 15, on_hand_meters: 23.45, currency: "RUB", cost_per_kg: null, cost_per_meter: 1100, is_active: true,
  });
  expect(readFabricPage(await request("directory/fabrics?query=фут&stock=available")).items[0].balance?.available_meters).toBe("23.450");
  await request("fabric-requirements", "POST", { garment_model_id: 6, fabric_id: fabric.id, meters_per_unit: 1.8, waste_percent: 5, is_primary: true });
  expect(readRequirementPage(await request("directory/fabric-requirements")).items[0].fabric_name).toBe("Футер");
  const category = await request("accessory-categories", "POST", { name: "Молнии", code: "ZIP", description: null, is_active: true });
  const accessory = await request("accessories", "POST", { ...stock, category_id: category.id, code: "ZIP-1", name: "Чёрная" });
  await request("accessory-requirements", "POST", { garment_model_id: 6, accessory_id: accessory.id, quantity_per_unit: 1, is_optional: false, notes: null });
  expect(readAccessoryPage(await request("directory/accessories")).items[0].model_count).toBe(1);
  expect(readAccessoryRequirementPage(await request("directory/accessory-requirements")).items[0].accessory_name).toBe("Чёрная");
});

test("По каждому размеру партия учитывает оплату и действующий резерв один раз", async () => {
  const product = readPresetDetail(await request("products/6"), 6);
  const db = database();
  for (const [index, status, minutes] of [[1, "paid", 120], [2, "pending", 1], [3, "pending", 70]] as const) {
    const key = `order-${index}`;
    db.prepare(`INSERT INTO orders (id,request_id,request_body,shopper_id,status,total,created_at)
      VALUES (?,?,'{}','customer',?,3900,datetime('now',?))`).run(key, key, status, `-${minutes} minutes`);
    db.prepare(`INSERT INTO order_items (order_id,model_id,name,image,color,size,inscription,quantity,price,
      utm_source,utm_medium,utm_campaign,commission) VALUES (?,'garment-buro-6','Худи','','black','XS','',?,3900,'','','',0)`).run(key,index);
  }
  const live = readPresetDetail(await request("products/6"), 6);
  expect(live.variants[0]).toMatchObject({ available_stock_quantity: 7, reserved_quantity: 3 });
  const update = (quantity: number) => request("products/6/stock", "PUT", {
    expected_version: product.version,
    variants: product.variants.map(row => ({ id: row.id, stock_quantity: row.size === "XS" ? quantity : row.stock_quantity })),
  });
  await expect(update(2)).rejects.toMatchObject({ status: 409 });
  expect(readPresetDetail(await update(4), 6).variants[0].available_stock_quantity).toBe(1);
  await expect(update(12)).rejects.toMatchObject({ status: 409 });
  expect(productBatch("garment-buro-6")?.remaining).toBe(41);
  const line = { modelId: "garment-buro-6", size: "XS", color: "black", quantity: 2, name: "Худи" };
  expect(() => requireBatchStock([line])).toThrow("Осталось 1");
  db.prepare("UPDATE orders SET created_at=datetime('now','-90 minutes') WHERE id='order-2'").run();
  expect(() => requireBatchStock([line])).not.toThrow();
  expect(readPresetDetail(await request("products/6"), 6).variants[0].available_stock_quantity).toBe(3);
});
