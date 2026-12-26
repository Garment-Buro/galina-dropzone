import { productionReferences } from "./production/assortment";
import { database } from "./db";
import { RequestError } from "./errors";
import { layoutForFit } from "./design-layout";
import type { DatabaseSync } from "node:sqlite";
import type { GarmentColor, Lettering, PurchaseFit, Size } from "@/lib/contracts";
import { DEFAULT_SIZE_DIMENSIONS } from "@/lib/gb-constructor/constants";
import type { ConstructorDecoration, ModelView } from "@/lib/gb-constructor/types";
import { layerDrawing, placedDrawing, textForLayer, type Fields } from "./design-render";
import { designDocument } from "./products";

type Line = {
  id:number; model_id:string; quantity:number; name:string; size:Size; price:number; image:string;
  color:GarmentColor; inscription:string; lettering:string|null; fit:string|null; sample:number;
  constructor_design_id:string|null; design_fields:string|null;
};
type CurrentJob = ReturnType<typeof freezeLine>;
type Layer = CurrentJob["layers"][number];
// Already paid jobs keep their original measurement reference and print files.
type LegacyLayer = Omit<Layer, "centerOffsetYCm"> & {centerFromZoneTopCm:number};
export type Job = CurrentJob | (Omit<CurrentJob,"version"|"layers"> & {version:1;layers:LegacyLayer[]});
const cm = (n:number)=>Math.round(n*100)/100;

function freezeLine(db:DatabaseSync,line:Line) {
  const revision = line.constructor_design_id;
  const fields:Fields = JSON.parse(line.design_fields ?? "{}");
  const fit:PurchaseFit|null = line.fit ? JSON.parse(line.fit) : null;
  const draft = revision ? layoutForFit(designDocument(revision),line.size,fit ?? undefined) : null;
  const garment = draft?.customization.garment ?? DEFAULT_SIZE_DIMENSIONS[line.size];
  const layers = (draft?.customization.decorations ?? []).map(layer=>{
    const bounds = draft!.modelBounds;
    const original = layer.originalId && db.prepare("SELECT sha,width,height,format FROM design_originals WHERE id=?").get(layer.originalId);
    // Persist the graded size and offsets in centimetres, independent of the screen resolution.
    return {
      uid:layer.uid, side:layer.view, name:layer.name, method:layer.categoryId ?? "prints", ref:layer.variantId,
      widthCm:cm(layer.widthCm), heightCm:cm(layer.heightCm), rotation:layer.rotation,
      centerOffsetCm:cm((layer.x-bounds.x-bounds.width/2)/10),
      centerOffsetYCm:cm((layer.y-bounds.y-bounds.height/2)/10),
      originalId:layer.originalId,original,
      text:textForLayer(layer,fields),
    };
  });
  return {version:2 as const,lineId:line.id,revision,modelId:line.model_id,name:line.name,size:line.size,color:line.color,
    material:draft?.customization.material,
    sample:Boolean(line.sample),image:line.image,fields,layers,inscription:line.inscription,
    lettering:(line.lettering ? JSON.parse(line.lettering) : []) as Lettering[],
    heightCm:fit?.lengthCm ?? (draft?.customization.fit?.selectedSize===line.size ? draft.customization.fit.lengthCm : null),garmentLengthCm:fit?.garmentLengthCm ?? garment?.heightCm ?? null,
    widthCm:fit?.widthCm ?? garment?.widthCm ?? null,
    sleeveMode:line.model_id==="rhinestone-denim" ? null : fit?.sleeveMode ?? (draft?.customization.fit?.selectedSize===line.size ? draft.customization.fit.sleeveMode : undefined) ?? "standard",
    comment:draft?.customization.comment ?? ""};
}

// Fail before reserving money for a size the workshop cannot approve.
export function checkProductionFiles(db: DatabaseSync, orderId: string) {
  const lines = db.prepare("SELECT * FROM order_items WHERE order_id=?").all(orderId) as unknown as Line[];
  for (const line of lines) {
    const frozen = db.prepare("SELECT specification FROM order_artwork WHERE line_id=?").get(line.id);
    const job: Job = frozen ? JSON.parse(String(frozen.specification)) : freezeLine(db, line);
    const refs = productionReferences(job.modelId, job.size, job);
    if (!refs.cards.length || refs.patternWarning || refs.files.length !== 1)
      throw new RequestError(`«${line.name}», размер ${line.size}, пока недоступен для пошива с выбранными мерками. Деньги не заблокированы.`, 409);
  }
}

export function prepareUnits(db:DatabaseSync,orderId:string) {
  db.prepare("INSERT OR IGNORE INTO work_projects(order_id) VALUES(?)").run(orderId);
  const lines = db.prepare("SELECT * FROM order_items WHERE order_id=? ORDER BY id").all(orderId) as unknown as Line[];
  const save = db.prepare("INSERT OR IGNORE INTO production_units(line_id,ordinal,specification) VALUES(?,?,?)");
  for (const line of lines) {
    const frozen=db.prepare("SELECT specification FROM order_artwork WHERE line_id=?").get(line.id);
    if (line.constructor_design_id && !frozen) throw new RequestError("Дождитесь подготовки файлов заказа. Повторите оформление.",409);
    const snapshot = frozen ? String(frozen.specification) : JSON.stringify(freezeLine(db,line));
    for (let i=1;i<=line.quantity;i++) save.run(line.id,i,snapshot);
    db.prepare(`INSERT OR IGNORE INTO work_units(id,requires_dtf) SELECT id,CASE WHEN EXISTS(SELECT 1 FROM json_each(specification,'$.layers') WHERE json_extract(value,'$.method')='prints') OR json_extract(specification,'$.inscription')<>'' THEN 1 ELSE 0 END
      FROM production_units WHERE line_id=?`).run(line.id);
  }
}

// A vector page with physical millimetre dimensions. Crop to the bounds of the rotated layers.
async function printSheet(job:CurrentJob,side:ModelView) {
  const layers = job.layers.filter(layer=>layer.side===side && layer.method==="prints");
  const draft = designDocument(job.revision!);
  const parts:string[] = [];
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for (const layer of layers) {
    const original = draft.customization.decorations.find(d=>d.uid===layer.uid) as ConstructorDecoration;
    const drawing = await layerDrawing(original,job.fields,false);
    const x = layer.centerOffsetCm*10,y=layer.centerOffsetYCm*10,w=layer.widthCm*10,h=layer.heightCm*10;
    const a=layer.rotation*Math.PI/180;
    const dx=(Math.abs(w*Math.cos(a))+Math.abs(h*Math.sin(a)))/2;
    const dy=(Math.abs(h*Math.cos(a))+Math.abs(w*Math.sin(a)))/2;
    left=Math.min(left,x-dx); right=Math.max(right,x+dx); top=Math.min(top,y-dy); bottom=Math.max(bottom,y+dy);
    parts.push(placedDrawing(drawing,x,y,w,h,layer.rotation));
  }
  if (!parts.length) throw new Error("Нет слоёв");
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${right-left}mm" height="${bottom-top}mm" viewBox="${left} ${top} ${right-left} ${bottom-top}">${parts.join("")}</svg>`);
}

// Persist the actual vector/raster output before payment. A later update to a font or
// illustration can never change an existing job, even when reprinting it months later.
export async function freezePrintFiles(lineId:number) {
  const db=database();
  if (db.prepare("SELECT 1 FROM order_artwork WHERE line_id=?").get(lineId)) return;
  const line=db.prepare("SELECT * FROM order_items WHERE id=?").get(lineId) as Line;
  const job=freezeLine(db,line);
  const generate=(side:ModelView)=>job.layers.some(layer=>layer.side===side && layer.method==="prints") ? printSheet(job,side) : null;
  const front=await generate("front"),back=await generate("back");
  db.prepare("INSERT OR IGNORE INTO order_artwork(line_id,specification,front,back) VALUES(?,?,?,?)")
    .run(line.id,JSON.stringify(job),front,back);
}
