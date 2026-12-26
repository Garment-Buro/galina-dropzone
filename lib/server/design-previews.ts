import { checkFitLength } from "./fit-guide";
import { freezePrintFiles } from "./unit-spec";
import { createHash, randomUUID } from "node:crypto";
import type { FieldStyles, Product, PurchaseFit, Size } from "@/lib/contracts";
import { database } from "./db";
import { designDocument } from "./products";
import { renderSide, textFields, validateFields } from "./design-render";
import { RequestError } from "./errors";
import { layoutForFit,checkLayout } from "./design-layout";

// The URL is an opaque capability. Names never enter access logs or query strings.
export function prepareRender(product: Product, size: Size, values: Record<string, string> = {},
    allowExample = false, retain = false, fit?: PurchaseFit, fieldStyles?: FieldStyles) {
  const revision = product.constructorDesignId!;
  checkFitLength(size, fit, product.fitGuide);
  const shape=fit ? {widthCm:fit.widthCm,garmentLengthCm:fit.garmentLengthCm,lengthCm:fit.lengthCm,sleeveMode:fit.sleeveMode} : undefined;
  const draft = layoutForFit(designDocument(revision),size,shape);
  const fields = validateFields(draft, values, allowExample, fieldStyles);
  // Keep the images frozen for previous orders separate from new full-garment renders.
  const signature = createHash("sha256").update(JSON.stringify([2,revision,size,shape,fields])).digest("hex");
  const db = database();
  if (Number(product.modelId.split("-").at(-1))>=6) {
    checkLayout(draft);
  }
  db.exec("DELETE FROM design_renders WHERE retained=0 AND touched<datetime('now','-7 days')");
  const {id} = db.prepare(`INSERT INTO design_renders(id,signature,revision,fields,size,fit,retained) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(signature) DO UPDATE SET touched=CURRENT_TIMESTAMP, retained=max(retained,excluded.retained)
      RETURNING id`).get(randomUUID(),signature,revision,JSON.stringify(fields),size,shape ? JSON.stringify(shape) : null,retain ? 1 : 0) as {id:string};
  const base = "/api/design/render/"+id;
  const boxes = Object.fromEntries(textFields(draft).map(field => [field.id, field.box]));
  return {fields,boxes,id,front:base+"/front",back:base+"/back"};
}

type Render = {size:Size;fit:string|null;revision:string; fields:string; product_id:number; partner_id:string; status:string; retained:number; image:Uint8Array|null};
const running = new Map<string,Promise<Buffer>>();

export async function resolveRender(id:string,side:"front"|"back",look:boolean,owner?:string,staff=false) {
  const row = database().prepare(`SELECT r.size,r.fit,r.revision,r.fields,r.retained,r.${side} AS image,d.product_id,i.partner_id,d.status
    FROM design_renders r JOIN partner_constructor_designs d ON d.id=r.revision
    JOIN partner_items i ON i.id=d.item_id WHERE r.id=?`).get(id) as Render | undefined;
  if (!row || (row.status!=="published" && !staff && row.partner_id!==owner)) throw new RequestError("Изображение недоступно.",404);
  if (!look && row.image) return Buffer.from(row.image);
  const key = id+side+look;
  if (running.has(key)) return running.get(key)!;
  if (running.size>=10) throw new RequestError("Примерочная занята, повторите через несколько секунд.",429);
  const rendering = renderSide(layoutForFit(designDocument(row.revision),row.size,row.fit ? JSON.parse(row.fit) : undefined),row.product_id,side,JSON.parse(row.fields),look)
    .then(image=>{
      if (!look && row.retained) database().prepare(`UPDATE design_renders SET ${side}=? WHERE id=? AND ${side} IS NULL`).run(image,id);
      return image;
    }).finally(()=>running.delete(key));
  running.set(key,rendering);
  return rendering;
}

// Finish both files before handing an order to the payment provider.
export async function freezeOrderImages(items:{id:string;image:string}[],owner?:string) {
  for (const {image,id:lineId} of items) {
    const id = /^\/api\/design\/render\/([0-9a-f-]+)\/(front|back)$/.exec(image)?.[1];
    if (id) {
      for (const side of ["front","back"] as const) await resolveRender(id,side,false,owner);
      await freezePrintFiles(Number(lineId));
    }
  }
}
