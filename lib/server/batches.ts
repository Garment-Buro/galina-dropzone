import { pilotStock } from "./production/assortment-store";
import { getModel } from "@/lib/catalog";
import type { ProductBatch } from "@/lib/contracts";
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

// The storefront and the final transaction share the same per-colour cap.
export function sizeStock(productId:number,size:string,color:string) {
  return pilotStock(productId,size) ?? constructorProduct(productId)?.variants.filter(v => v.size === size &&
    (/^#(?:f|e)/i.test(v.color_hex ?? "") ? "milk" : "black") === color).reduce((sum,v)=>sum+v.stock_quantity,0) ?? 0;
}

export const reservationMinutes = 30;
export const activeOrder = `f.stage IS NOT 'cancelled' AND
  (o.status = 'paid' OR o.created_at > datetime('now', '-${reservationMinutes} minutes'))`;

type StockLine = { modelId:string; size:string; color:string; quantity:number; name:string };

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

export function requireBatchStock(lines:Iterable<StockLine>, exclude?:string) {
  const requests = new Map<string,{line:StockLine; count:number; limit:number; variant:boolean}>();
  for (const line of lines) {
    const {modelId,size,color,quantity} = line;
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
  for (const {line,count,limit,variant} of requests.values()) {
    const left = remaining(line.modelId,limit,exclude,variant ? line : undefined);
    if (count > left) throw new RequestError(`«${line.name}»${variant ? " · "+line.size : ""}. ${left ? "Осталось "+left+" шт." : "Партия распродана."} Обновите корзину.`,409);
  }
}
