import { publicFitGuide } from "./fit-guide";
import { fabricMatchesColor } from "@/lib/gb-constructor/colors";
import type { ConstructorProduct } from "@/lib/gb-constructor/product";
import { database } from "./db";
import { RequestError } from "./errors";
import { constructorCatalog, type ConstructorCatalog, type ConstructorMaterial } from "@/lib/gb-constructor/catalog";
import { withAvailability } from "./batches";
import { initAssortment, list, record } from "./production/assortment-store";

// Uploading a file to the private administration workspace doesn't make it
// public. Only a front/back photo linked to an immutable pilot SKU is served.
export function constructorModelImage(id: string) {
  if (!/^[1-9]\d{0,5}$/.test(id)) throw new RequestError("Изображение не найдено.", 404);
  initAssortment();
  const url = "/api/constructor/model/" + id;
  const linked = constructorCatalog.some(base => record("products", base.id).variants.some(row =>
    row.images?.split(",").includes(url)));
  const file = linked && database().prepare(`SELECT content_type, bytes FROM production_library_files
    WHERE kind='public' AND id=?`).get(Number(id));
  if (!file) throw new RequestError("Изображение не найдено.", 404);
  return { bytes: Buffer.from(file.bytes as Uint8Array), contentType: String(file.content_type) };
}

function addImage(assets: ConstructorProduct["media_assets"], url: string, sort_order: number) {
  const fileId = Number(url.split("/").at(-1));
  // Library IDs and local model assets occupy separate numeric ranges.
  const media_id = 1_000_000 + fileId;
  if (!assets.some(row => row.id === media_id)) {
    const file = database().prepare("SELECT content_type FROM production_library_files WHERE kind='public' AND id=?").get(fileId);
    if (!file) throw new RequestError("Изображение основы не найдено.", 404);
    assets.push({ id: media_id, url, content_type: file.content_type as ConstructorProduct["media_assets"][number]["content_type"] });
  }
  return { media_id, sort_order, role: "images" };
}

// Never expose warehouse accounting, supplier codes or production costs.
export function publicConstructorCatalog(): ConstructorCatalog {
  initAssortment();
  const categories = list("model-categories").filter(row => row.is_active).map(({ id, name }) => ({ id, name }));
  const fabrics = new Map(list("fabrics").filter(row => row.is_active).map(row => [row.id, row]));
  const products = constructorCatalog.flatMap(base => {
    const model = record("models", base.id);
    const categoryId = model.category_id;
    if (!model.is_active || categoryId === null || !categories.some(row => row.id === categoryId)) return [];
    const preset = withAvailability(record("products", base.id));
    if (!preset.is_active) return [];
    const materials: ConstructorMaterial[] = [];
    for (const color of new Set(preset.variants.map(row => row.color))) {
      if (!color) continue;
      const ids = preset.constructor_fabrics?.find(row => row.color === color)?.ids;
      if (!ids?.length) {
        materials.push({ id: 0, name: "Основная", description: preset.composition || "", color });
        continue;
      }
      for (const id of ids) {
        const fabric = fabrics.get(id);
        if (!fabric || !fabricMatchesColor(fabric, color)) continue;
        const description = [fabric.material_type, fabric.density_gsm && fabric.density_gsm + " г/м²"].filter(Boolean).join(" · ");
        materials.push({ id, name: fabric.name, color, description });
      }
    }
    const assets = [...base.media_assets];
    const variants = preset.variants.map(row => ({
      id: row.id, color: row.color, color_hex: row.color_hex, size: row.size,
      width_cm: row.width_cm, height_cm: row.height_cm,
      images: row.images?.split(",").map((url, index) => addImage(assets, url, index)) ?? [],
      stock_quantity: materials.some(fabric => fabric.color === row.color) ? row.available_stock_quantity : 0,
    }));
    return [{
      ...base, fitGuide: publicFitGuide(model), title: model.name, price: preset.price, categoryId, materials, variants, media_assets: assets,
      stock_quantity: variants.reduce((sum, row) => sum + row.stock_quantity, 0),
    }];
  });
  return { categories, products };
}
