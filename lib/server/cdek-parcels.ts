import { z } from "zod";
import type { Parcel } from "@/lib/checkout";
import { isPilotModel } from "@/lib/production/pilotModels";
import { cdekMode, checkoutMode } from "./checkout-store";
import { database } from "./db";
import { RequestError } from "./errors";
import { initAssortment, list } from "./production/assortment-store";

const side = z.int().min(1).max(400);
export const parcelSchema = z.object({ weight: z.int().min(1).max(150000), length: side, height: side, width: side });

export function parcels(lines: { quantity: number; modelId: string }[]) {
  if (lines.reduce((sum, line) => sum + line.quantity, 0) > 30) throw new RequestError("Разделите заказ на отправления до 30 вещей.");
  if (cdekMode() === "demo") {
    return lines.flatMap(line => Array.from({ length: line.quantity }, () => ({ weight: 900, length: 38, height: 12, width: 30 })));
  }

  let overrides: Record<string, Parcel>;
  try {
    overrides = z.record(z.string(), parcelSchema).parse(JSON.parse(process.env.DROPZONE_CDEK_PARCELS || "{}"));
  } catch {
    throw new RequestError("Уточняем размеры упаковки. Обратитесь в поддержку.", 503);
  }
  initAssortment();
  const pilot = database().prepare("SELECT last_id FROM production_reference_sequence WHERE kind='cdek-pilot-box'").get()?.last_id;
  const testing = checkoutMode() === "demo" && process.env.DROPZONE_CDEK_PILOT_BOX === "1";
  const standard = process.env.DROPZONE_CDEK_DEFAULT_BOX_CODE?.trim();
  const boxes = list("boxes").filter(box => box.is_active && box.cdek_parcel && (testing || box.id !== pilot || box.code === standard));
  const models = list("models").filter(model => model.is_active);
  const rules = list("packaging-rules").sort((a, b) => a.priority - b.priority || a.id - b.id);

  function forModel(modelId: string) {
    if (Object.hasOwn(overrides, modelId)) return overrides[modelId];
    const id = Number(/^garment-buro-(\d+)$/.exec(modelId)?.[1]);
    const model = models.find(row => isPilotModel(id) ? row.id === id : row.code.toLowerCase() === modelId.toLowerCase());
    const matching = rules.filter(rule => rule.garment_model_id === model?.id);
    for (const rule of matching) {
      const box = boxes.find(row => row.id === rule.box_id);
      if (box) return box.cdek_parcel;
    }
    // The pilot also has static storefront products without a linked production model.
    if (standard && !matching.length) return boxes.find(row => row.code === standard)?.cdek_parcel;
    if (testing && !matching.length) return boxes.find(row => row.id === pilot)?.cdek_parcel;
  }

  return lines.flatMap(({ modelId, quantity }) => {
    const parcel = parcelSchema.safeParse(forModel(modelId)).data;
    if (!parcel) throw new RequestError("Нет данных упаковки для одного из изделий.", 409);
    return Array.from({ length: quantity }, () => parcel);
  });
}
