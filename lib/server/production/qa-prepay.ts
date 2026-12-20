import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { QaPrepayDecision, QaPrepayView } from "@/lib/production/qa-prepay-types";
import { reservationMinutes } from "../batches";
import { database,transaction } from "../db";
import { RequestError } from "../errors";
import { readQaPrint } from "../k52-qa-print";
import { readQaBicep2d } from "../k52-qa-bicep-2d";
import type { Job } from "../unit-spec";
import type { Staff } from "./auth";
import { qaCutEnabled } from "./qa-cut";
import { assertQaSingleUnit } from "./qa-single-unit";

const sha=(value:Uint8Array|string)=>createHash("sha256").update(value).digest("hex");
const missing=()=>new RequestError("Учебный пакет до оплаты недоступен.",404);
const conflict=(message:string)=>new RequestError(message,409);
const binding=z.string().regex(/^[0-9a-f]{64}$/i);
const reviewSchema=z.discriminatedUnion("decision",[
  z.strictObject({binding,decision:z.literal("approve"),checked:z.literal(true)}),
  z.strictObject({binding,decision:z.literal("return"),reason:z.string().trim().min(1).max(500)}),
]);

export function qaPrepayEnabled() {
  const file=process.env.DROPZONE_DB_PATH ?? "";
  return process.env.DROPZONE_K52_PREPAY_QA==="1" && isAbsolute(file) && qaCutEnabled();
}

function loadPackage(db:DatabaseSync,orderId:string) {
  if(!qaPrepayEnabled()) throw missing();
  const row=db.prepare(`SELECT o.status,o.total,o.checkout,o.request_body,
    CAST(strftime('%s',o.created_at) AS INTEGER)*1000 AS created_ms, f.stage,
    i.id AS line_id,i.quantity,i.constructor_design_id,s.revision,
    a.specification,a.front,a.back
    FROM orders o JOIN sample_orders s ON s.order_id=o.id
    JOIN order_items i ON i.order_id=o.id AND i.sample=1
    JOIN order_artwork a ON a.line_id=i.id
    LEFT JOIN order_fulfillment f ON f.order_id=o.id WHERE o.id=?`).get(orderId);
  if(!row || row.revision!==row.constructor_design_id ||
    !row.checkout || JSON.parse(String(row.checkout)).mode!=="demo") throw missing();
  const job=JSON.parse(String(row.specification)) as Job;
  if(!job.sample || !job.k52 || !job.revision || job.revision!==row.revision || job.lineId!==row.line_id) throw missing();
  assertQaSingleUnit(db,orderId);
  const {revision,k52}=job;
  const archive=db.prepare("SELECT filename,bytes FROM constructor_k52_patterns WHERE revision=? AND calculation_id=?").get(revision,k52.calculationId);
  if(!archive || !(archive.bytes instanceof Uint8Array) ||
    !Buffer.from(archive.bytes).includes("K52 EXPERIMENTAL / RELEASE=false / DO NOT CUT")) throw missing();
  const dxfSha256=sha(archive.bytes);
  const expectsPrint=k52.fixturePrint ?? (k52.qaPng ? "k52-qa-owned-png-v1" : null);
  const print=expectsPrint ? readQaPrint(db,revision,k52.calculationId,dxfSha256,k52.qaPng?.panel ?? "back") : null;
  const hasLayout=Boolean(k52.dimensions.bicepMm || k52.dimensions.hemMm);
  const layout=hasLayout ? readQaBicep2d(db,revision,k52.calculationId,dxfSha256) : null;
  if((expectsPrint && print?.metadata.fixtureId!==expectsPrint) || (hasLayout && !layout)) throw missing();
  const expiresAt=Number(row.created_ms)+reservationMinutes*60_000;
  if(!Number.isSafeInteger(row.created_ms) || !Number.isSafeInteger(row.total)) throw missing();
  const manifest={schemaVersion:1 as const,release:false as const,phase:"before-demo-payment" as const,
    orderId,lineId:job.lineId,revision,calculationId:k52.calculationId,dimensions:k52.dimensions,size:job.size,
    amountRub:Number(row.total),expiresAt,specificationSha256:sha(String(row.specification)),
    orderSnapshotSha256:sha(String(row.request_body)),
    dxf:{filename:String(archive.filename),sha256:dxfSha256},
    artworkSha256:{front:row.front instanceof Uint8Array ? sha(row.front) : null,back:row.back instanceof Uint8Array ? sha(row.back) : null},
    picture:layout ? {filename:layout.filename,sha256:layout.sha256} : null,
    print:print ? {filename:print.metadata.filename,sha256:print.metadata.svgSha256} : null,
  };
  return {manifest:{...manifest,binding:sha(JSON.stringify(manifest))},archive:archive.bytes,layout,print,
    state:row.status==="paid" ? "paid-demo" as const : row.stage==="cancelled" ? "cancelled" as const :
      Date.now()>=expiresAt ? "expired" as const : "awaiting-demo-payment" as const};
}
function storedDecision(db:DatabaseSync,id:string):QaPrepayDecision|null {
  if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='qa_k52_prepay' AND type='table'").get()) return null;
  const row=db.prepare("SELECT event FROM qa_k52_prepay WHERE order_id=?").get(id);
  return row ? JSON.parse(String(row.event)) : null;
}
function view(db:DatabaseSync,id:string,pack=loadPackage(db,id)):QaPrepayView {
  const event=storedDecision(db,id);
  const decision=event?.binding===pack.manifest.binding ? event : null;
  return {manifest:pack.manifest,state:pack.state,decision,
    demoPaymentAllowed:pack.state==="awaiting-demo-payment" && decision?.decision==="approve",release:false};
}
function technician(staff:Staff) {
  if(!qaPrepayEnabled()) throw missing();
  if(!staff.stations.includes("tech")) throw new RequestError("Нужен учебный доступ технолога.",403);
}
export function readQaPrepay(staff:Staff,id:string):QaPrepayView {
  technician(staff);
  return view(database(),id);
}
export function decideQaPrepay(staff:Staff,id:string,key:string|null,input:unknown):QaPrepayView {
  technician(staff);
  const requestId=z.uuid().parse(key);
  const command=reviewSchema.parse(input);
  return transaction(db=>{
    const pack=loadPackage(db,id);
    if(pack.manifest.binding!==command.binding) throw conflict("Пакет до оплаты изменился. Откройте свежий пакет.");
    const reason=command.decision==="return" ? command.reason : null;
    db.exec("CREATE TABLE IF NOT EXISTS qa_k52_prepay(request_id TEXT PRIMARY KEY, order_id TEXT UNIQUE NOT NULL, event TEXT NOT NULL)");
    const replay=db.prepare("SELECT order_id,event FROM qa_k52_prepay WHERE request_id=?").get(requestId);
    if(replay){
      const event=JSON.parse(String(replay.event)) as QaPrepayDecision;
      if(replay.order_id!==id || event.actorId!==staff.id || event.binding!==command.binding ||
        event.decision!==command.decision || event.reason!==reason) throw conflict("Номер уже относится к другому решению.");
      return view(db,id,pack);
    }
    if(pack.state!=="awaiting-demo-payment") throw conflict("Это учебное оформление уже закрыто.");
    if(storedDecision(db,id)) throw conflict("Решение уже записано. Для исправления нужен новый образец и заказ.");
    const decision:QaPrepayDecision={id:requestId,binding:command.binding,revision:pack.manifest.revision,
      actorId:staff.id,at:new Date().toISOString(),decision:command.decision,reason,release:false};
    db.prepare("INSERT INTO qa_k52_prepay(request_id,order_id,event) VALUES(?,?,?)").run(requestId,id,JSON.stringify(decision));
    return view(db,id,pack);
  });
}
export function downloadQaPrepay(staff:Staff,id:string,artifact:string):Response {
  technician(staff);
  const pack=loadPackage(database(),id);
  const item=artifact==="dxf" ? {filename:pack.manifest.dxf.filename,bytes:pack.archive,type:"application/dxf"} :
    artifact==="print" && pack.print ? {filename:pack.print.metadata.filename,bytes:pack.print.bytes,type:"image/svg+xml"} :
    artifact==="pattern-2d" && pack.layout ? {filename:pack.layout.filename,bytes:pack.layout.bytes,type:"image/svg+xml"} : null;
  if(!item) throw missing();
  return new Response(new Uint8Array(item.bytes),{headers:{
    "Content-Type":item.type,"Content-Disposition":'attachment; filename="'+item.filename+'"',
    "Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; img-src data:; sandbox",
  }});
}

// Called inside the same transaction that could mark the demo order paid.
export function assertQaPrepayApproval(db:DatabaseSync,id:string) {
  if(!qaPrepayEnabled()) return;
  const experimental=db.prepare(`SELECT 1 FROM order_items i
    LEFT JOIN order_artwork a ON a.line_id=i.id
    LEFT JOIN partner_constructor_designs d ON d.id=i.constructor_design_id
    WHERE i.order_id=? AND i.sample=1 AND (
      json_type(a.specification,'$.k52')='object' OR json_type(d.document,'$.customization.k52')='object'
      OR EXISTS(SELECT 1 FROM constructor_k52_patterns k WHERE k.revision=i.constructor_design_id)) LIMIT 1`).get(id);
  if(!experimental) return; // Normal product demo orders keep the existing checkout.
  if(!view(db,id).demoPaymentAllowed) throw conflict("Для учебной оплаты нужна проверка именно этой редакции технологом.");
}

