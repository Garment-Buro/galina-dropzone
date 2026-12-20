import { z } from "zod";
import { sizes, garmentColors } from "@/lib/contracts";
import { letteringSchema } from "@/lib/lettering-schema";
import { getFitRangeForSize } from "@/lib/gb-constructor/utils/constructor";
import type { Product, GarmentColor } from "@/lib/contracts";

const schema=z.strictObject({
  size:z.enum(sizes),
  color:z.enum(garmentColors.map(({id})=>id)),
  fit:z.strictObject({sleeveMode:z.enum(["standard","height"]),lengthCm:z.int(),widthCm:z.int()}).optional(),
  lettering:letteringSchema,
});
export type CatalogBuyerDraft=z.infer<typeof schema>;

export function readCatalogBuyerDraft(key:string,product:Product,colors:readonly GarmentColor[]) {
  try {
    const raw=window.sessionStorage.getItem(key);
    if(!raw || raw.length>4096) return;
    const parsed=schema.safeParse(JSON.parse(raw));
    if(!parsed.success) return;
    const {size,color,fit}=parsed.data;
    if(!product.sizes.includes(size) || product.stockBySize?.[size]===0 || !colors.includes(color)) return;
    const range=getFitRangeForSize(size);
    if(fit && (fit.lengthCm<range.length.min || fit.lengthCm>range.length.max ||
      fit.widthCm<range.width.min || fit.widthCm>range.width.max)) return;
    return parsed.data;
  } catch { /* Configuring without browser storage remains supported. */ }
}

export function writeCatalogBuyerDraft(key:string,value:CatalogBuyerDraft) {
  try { window.sessionStorage.setItem(key,JSON.stringify(value)); }
  catch { /* Do not block preview or checkout when storage is disabled. */ }
}

