import { buyerColor } from "@/lib/gb-constructor/colors";
import { isPilotModel } from "@/lib/production/pilotModels";
import { pilotStock, type Records } from "./production/assortment-store";
import { getModel } from "@/lib/catalog";
import type { Product, ProductBatch } from "@/lib/contracts";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { database } from "./db";
import { RequestError } from "./errors";

function openingBatch(modelId: string): ProductBatch | undefined {
  if (getModel(modelId)) return { total: 100, remaining: 50 };

  const importedId = /^garment-buro-(\d+)$/.exec(modelId)?.[1];
  const imported = importedId ? constructorProduct(Number(importedId)) : undefined;
  if (imported) return { remaining: pilotStock(Number(importedId)) ?? imported.stock_quantity };
}

// Admin stock is the opening quantity. Holds and sales are always subtracted exactly once.

export function availableStock(modelId:string,size:string,color:string,stock:number) {
  return remaining(modelId,stock,undefined,{modelId,size,color,quantity:0,name:""});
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

// The storefront and the final transaction share the same per-colour cap.
export function sizeStock(productId:number,size:string,color:string) {
  return pilotStock(productId,size,color) ?? constructorProduct(productId)?.variants.filter(v => v.size === size &&
    buyerColor(v.color_hex) === color).reduce((sum,v)=>sum+v.stock_quantity,0) ?? 0;
}

export const reservationMinutes = 30;
export const activeOrder = `f.stage IS NOT 'cancelled' AND
  ${process.env.DROPZONE_CHECKOUT_MODE === "live" ? "json_extract(o.checkout,'$.mode') = 'live' AND" : ""}
  (o.status = 'paid' OR EXISTS(SELECT 1 FROM checkout_holds h WHERE h.order_id=o.id) OR o.created_at > datetime('now', '-${reservationMinutes} minutes'))`;

type StockLine = { itemId?: string | null; modelId:string; size:string; color:string; quantity:number; name:string };

// Hold inventory in the same IMMEDIATE transaction that creates or pays an order.
// An expired hold releases itself, without requiring a background job.
function remaining(modelId:string, limit:number, exclude?:string, variant?:StockLine) {
  const result = database().prepare(`SELECT COALESCE(SUM(i.quantity),0) AS held FROM order_items i
    JOIN orders o ON o.id=i.order_id LEFT JOIN order_fulfillment f ON f.order_id=o.id
    WHERE i.model_id=? AND o.id IS NOT ? AND (? IS NULL OR (i.size=? AND i.color=?)) AND ${activeOrder}`)
    .get(modelId,exclude ?? null,variant?.size ?? null,variant?.size ?? null,variant?.color ?? null)!;
  return Math.max(0,limit-Number(result.held));
}

export function productBatch(modelId:string):ProductBatch|undefined {
  const opening = openingBatch(modelId);
  if (opening) return {...opening,remaining:remaining(modelId,opening.remaining)};
}

function editionStock(itemId: string, exclude?: string) {
  const row = database().prepare(`SELECT edition, edition - (
      SELECT COALESCE(SUM(i.quantity),0) FROM order_items i JOIN orders o ON o.id=i.order_id
      LEFT JOIN order_fulfillment f ON f.order_id=o.id
      WHERE i.partner_item_id=? AND o.id IS NOT ? AND ${activeOrder}
    ) AS remaining FROM publication_settings WHERE item_id=?`).get(itemId, exclude ?? null, itemId);
  if (row) return {total:Number(row.edition),remaining:Math.max(0,Number(row.remaining))};
}

export function storefrontBatch({ modelId, slug, stockBySize }: Pick<Product, "modelId" | "slug" | "stockBySize">) {
  // Published constructor items fix a single colour. Their size breakdown
  // already excludes paid items and live holds in that colour only.
  const stock = stockBySize
    ? { remaining: Object.values(stockBySize).reduce((sum, count) => sum + count, 0) }
    : productBatch(modelId);
  const item = database().prepare("SELECT id FROM partner_items WHERE slug=? AND status='published'").get(slug);
  const edition = item && editionStock(String(item.id));
  if (!edition) return stock;
  return { ...edition, remaining: Math.min(edition.remaining, stock?.remaining ?? Infinity) };
}

export function requireBatchStock(lines:Iterable<StockLine>, exclude?:string) {
  const editions = new Map<string, number>();
  const requests = new Map<string,{line:StockLine; count:number; limit:number; variant:boolean}>();
  for (const line of lines) {
    const {modelId,size,color,quantity} = line;
    if (line.itemId) editions.set(line.itemId,(editions.get(line.itemId) ?? 0) + quantity);
    const add = (key:string,limit:number,variant:boolean) =>
      requests.set(key,{line,limit,variant,count:(requests.get(key)?.count ?? 0)+quantity});
    const opening = openingBatch(modelId);
    if (opening) add(modelId,opening.remaining,false);
    const imported = /^garment-buro-(\d+)$/.exec(modelId);
    if (imported) {
      const stock = sizeStock(Number(imported[1]),size,color);
      add([modelId,color,size].join("/"),stock ?? 0,true);
    }
  }
  for (const [id, quantity] of editions) {
    const stock = editionStock(id, exclude);
    if (stock && quantity > stock.remaining) throw new RequestError("Недостаточно вещей в тираже. Осталось " + stock.remaining + " шт.",409);
  }
  for (const {line,count,limit,variant} of requests.values()) {
    const left = remaining(line.modelId,limit,exclude,variant ? line : undefined);
    if (count > left) throw new RequestError(`«${line.name}»${variant ? " · "+line.size : ""}. ${left ? "Осталось "+left+" шт." : "Лимит выпуска исчерпан."} Обновите корзину.`,409);
  }
}
