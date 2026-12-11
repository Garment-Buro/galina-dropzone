import { getModel } from "@/lib/catalog";
import type { ProductBatch } from "@/lib/contracts";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { database } from "./db";
import { RequestError } from "./errors";

function openingBatch(modelId: string): ProductBatch | undefined {
  if (getModel(modelId)) return { total: 100, remaining: 50 };

  const importedId = /^garment-buro-(\d+)$/.exec(modelId)?.[1];
  const imported = importedId ? constructorProduct(Number(importedId)) : undefined;
  if (imported) return { remaining: imported.stock_quantity };
}

export function productBatch(modelId: string): ProductBatch | undefined {
  const opening = openingBatch(modelId);
  if (!opening) return;

  const { sold } = database().prepare(`
    SELECT COALESCE(SUM(i.quantity), 0) AS sold
    FROM order_items i JOIN orders o ON o.id = i.order_id
    LEFT JOIN order_fulfillment f ON f.order_id = o.id
    WHERE i.model_id = ? AND o.status = 'paid' AND f.stage IS NOT 'cancelled'
  `).get(modelId) as { sold: number };

  return { ...opening, remaining: Math.max(0, opening.remaining - sold) };
}

export function requireBatchStock(lines: Iterable<{ modelId: string; quantity: number; name: string }>) {
  const requested = new Map<string, { quantity: number; name: string }>();
  for (const { modelId, quantity, name } of lines) {
    requested.set(modelId, { quantity: (requested.get(modelId)?.quantity ?? 0) + quantity, name });
  }
  for (const [modelId, { quantity, name }] of requested) {
    const batch = productBatch(modelId);
    if (batch && quantity > batch.remaining) {
      const available = batch.remaining ? `Осталось ${batch.remaining} шт.` : "Партия распродана.";
      throw new RequestError(`«${name}». ${available} Обновите количество в корзине.`, 409);
    }
  }
}
