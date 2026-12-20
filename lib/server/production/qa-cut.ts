import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { checkoutMode } from "../checkout-store";
import { database, transaction } from "../db";
import { RequestError } from "../errors";
import type { Job } from "../unit-spec";
import { readQaPrint } from "../k52-qa-print";
import { readQaBicep2d } from "../k52-qa-bicep-2d";
import type { Staff } from "./auth";
import { makeQaScaleSheet } from "./qa-scale-pdf";
import { assertQaSingleUnit } from "./qa-single-unit";
import type { QaCutView, QaReview, QaCutPreflight, QaCutManifest } from "@/lib/production/qa-cut-types";

const hash=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
export function qaPngEnabled() {
  return process.env.DROPZONE_K52_PNG_QA==="1" && isAbsolute(process.env.DROPZONE_DB_PATH ?? "") && qaCutEnabled();
}
export function qaCutEnabled() {
  const path=process.env.DROPZONE_DB_PATH ?? "";
  return process.env.DROPZONE_K52_CUT_QA==="1" && checkoutMode()==="demo" &&
    /[/\\]dot-k52-cutter-[\w-]+[/\\]isolated\.sqlite$/i.test(path);
}
const missing=()=>new RequestError("Учебный пакет раскроя недоступен.",404);
const mismatch=(message:string)=>new RequestError(message,409);
const packageBinding={ packageHash:z.string().regex(/^[0-9a-f]{64}$/), bagId:z.string().min(1).max(64), expectedVersion:z.int().positive() };
const requestSchema=z.strictObject({ ...packageBinding, checksConfirmed:z.literal(true), reviewId:z.uuid() });
const reviewSchema=z.discriminatedUnion("decision",[
  z.strictObject({...packageBinding,decision:z.literal("approve"),checked:z.literal(true)}),
  z.strictObject({...packageBinding,decision:z.literal("return"),reason:z.string().trim().min(1).max(500)}),
]);
type QaStation="cut"|"tech";
const checks=[
  "Сверить учебный Bag ID, единицу и версию заказа.",
  "Проверить, что скачивается архивный DXF этого образца с DO NOT CUT.",
  "Не передавать файл станку и не начинать физический раскрой.",
] as const;
function readManifest(staff:Staff,projectId:number,unitId:number,station:QaStation="cut") {
  if (!qaCutEnabled()) throw missing();
  if (!staff.stations.includes(station)) throw new RequestError("Нет доступа к этому учебному участку.",403);
  const db=database();
  const row=db.prepare(`SELECT p.version,p.state,o.id AS order_id,o.checkout,u.specification,u.id AS unit_id,w.lane
    FROM work_projects p JOIN orders o ON o.id=p.order_id
    JOIN order_fulfillment f ON f.order_id=o.id AND f.stage='confirmed'
    JOIN order_items i ON i.order_id=o.id JOIN production_units u ON u.line_id=i.id
    JOIN work_units w ON w.id=u.id WHERE o.rowid=? AND u.id=?`).get(projectId,unitId);
  if (!row || row.state!=="inbox" || row.lane!=="inbox" || !row.checkout ||
      JSON.parse(String(row.checkout))?.mode!=="demo") throw missing();
  const job=JSON.parse(String(row.specification)) as Job;
  if (!job.sample || !job.k52 || !job.revision) throw missing();
  assertQaSingleUnit(db,String(row.order_id),true);
  const archive=db.prepare("SELECT filename,bytes FROM constructor_k52_patterns WHERE revision=? AND calculation_id=?")
    .get(job.revision,job.k52.calculationId);
  if (!archive || !(archive.bytes instanceof Uint8Array) ||
      !Buffer.from(archive.bytes).includes("K52 EXPERIMENTAL / RELEASE=false / DO NOT CUT")) throw missing();
  const dxfSha256=hash(archive.bytes);
  const expectsPrint=job.k52.fixturePrint ?? (job.k52.qaPng ? "k52-qa-owned-png-v1" : null);
  const print=expectsPrint ? readQaPrint(db,job.revision,job.k52.calculationId,dxfSha256,job.k52.qaPng?.panel ?? "back") : null;
  if(expectsPrint && print?.metadata.fixtureId!==expectsPrint)throw missing();
  const hasQa2d=Boolean(job.k52.dimensions.bicepMm || job.k52.dimensions.hemMm);
  const layout=hasQa2d ? readQaBicep2d(db,job.revision,job.k52.calculationId,dxfSha256) : null;
  if(hasQa2d && !layout)throw missing();
  const manifest={ schemaVersion:1 as const, mode:"cut-training" as const, release:false as const,
    bagId:`QA-BAG-${projectId}`, projectId, unitId, version:Number(row.version), revision:job.revision,
    calculationId:job.k52.calculationId, dimensions:job.k52.dimensions,
    specificationHash:hash(String(row.specification)),
    artifact:{filename:String(archive.filename),sha256:dxfSha256}, print:print?.metadata,
    pattern2d:layout ? {filename:layout.filename,sha256:layout.sha256,dxfSha256:layout.dxfSha256} : undefined,checks };
  return {...manifest,packageHash:hash(JSON.stringify(manifest))};
}
function preflightFor(manifest:QaCutManifest):QaCutPreflight {
  // Derived reading aid only. Do not change previously frozen hashes or QA decisions.
  return {
    physicalApproval:false,
    scaleTarget:{horizontalMm:100,verticalMm:100,squareMm:50,format:"A4",filename:"K52-QA-A4-SCALE-DO-NOT-CUT.pdf"},
    checks:[
      {id:"fabric",state:"missing",evidence:"Фактическое полотно: артикул, партия и измеренная полезная ширина рулона с источником замера."},
      {id:"scale",state:"missing",evidence:"Пробная печать 1:1: измеренные X и Y с физического листа, вывод/принтер, дата и ответственный. PDF — только контрольная мишень."},
      {id:"grain-notches",state:"missing",evidence:"Долевая, зеркальные пары и соответствие монтажных надсечек по проверенному комплекту лекал."},
      {id:"print-route",state:manifest.print ? "example-only" : "missing",evidence:manifest.print
        ? "Подтвердить технологический маршрут для детали, указанной в учебном SVG."
        : "Подтвердить, нужен ли принт, когда он выполняется относительно раскроя, и какой файл относится к операции."},
      {id:"equipment",state:"missing",evidence:"Оборудование: подтверждение специалиста, что импорт верной версии и контрольный вывод подходят для маршрута. Машина не подключена."},
    ],
  };
}
function readReview(packageHash:string):QaReview|null {
  const db=database();
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='qa_k52_review' AND type='table'").get()) return null;
  const row=db.prepare("SELECT event FROM qa_k52_review WHERE package_hash=?").get(packageHash);
  return row ? JSON.parse(String(row.event)) : null;
}
export function readQaCut(staff:Staff,projectId:number,unitId:number,station:QaStation="cut"):QaCutView {
  const manifest=readManifest(staff,projectId,unitId,station);
  const db=database();
  const hasTable=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='qa_cut_ack' AND type='table'").get();
  const row=hasTable && db.prepare("SELECT event FROM qa_cut_ack WHERE package_hash=?").get(manifest.packageHash);
  return { manifest, event:row ? JSON.parse(String(row.event)) : null, review:readReview(manifest.packageHash), preflight:preflightFor(manifest) };
}
export function reviewQaCut(staff:Staff,projectId:number,unitId:number,key:string|null,input:unknown):QaCutView {
  const requestId=z.uuid().parse(key);
  const command=reviewSchema.parse(input);
  return transaction(db=>{
    const manifest=readManifest(staff,projectId,unitId,"tech");
    if (command.packageHash!==manifest.packageHash || command.bagId!==manifest.bagId || command.expectedVersion!==manifest.version) {
      throw mismatch("Учебный пакет изменился. Откройте свежий пакет.");
    }
    const reason=command.decision==="return" ? command.reason : null;
    db.exec("CREATE TABLE IF NOT EXISTS qa_k52_review (request_id TEXT PRIMARY KEY, package_hash TEXT UNIQUE NOT NULL, event TEXT NOT NULL)");
    const replay=db.prepare("SELECT event FROM qa_k52_review WHERE request_id=?").get(requestId);
    if (replay) {
      const prior=JSON.parse(String(replay.event)) as QaReview;
      if(prior.packageHash!==manifest.packageHash || prior.actorId!==staff.id ||
         prior.decision!==command.decision || prior.reason!==reason) throw mismatch("Этот номер уже связан с другим решением.");
      return readQaCut(staff,projectId,unitId,"tech");
    }
    if (readReview(manifest.packageHash)) throw mismatch("Для этой редакции решение уже записано. Для исправления сохраните новый образец.");
    const event:QaReview={id:requestId,actorId:staff.id,at:new Date().toISOString(),decision:command.decision,reason,
        packageHash:manifest.packageHash,revision:manifest.revision,release:false};
    db.prepare("INSERT INTO qa_k52_review(request_id,package_hash,event) VALUES(?,?,?)").run(requestId,manifest.packageHash,JSON.stringify(event));
    return readQaCut(staff,projectId,unitId,"tech");
  });
}
function svgDownload(bytes:Uint8Array,filename:string) {
  return new Response(new Uint8Array(bytes),{headers:{
    "Content-Type":"image/svg+xml; charset=utf-8","Content-Disposition":'attachment; filename="'+filename+'"',
    "Content-Security-Policy":"default-src 'none'; img-src data:; sandbox","X-Content-Type-Options":"nosniff",
  }});
}
export function downloadQaCut2d(staff:Staff,projectId:number,unitId:number,station:QaStation="cut") {
  const manifest=readManifest(staff,projectId,unitId,station);
  if(!manifest.pattern2d)throw missing();
  const file=readQaBicep2d(database(),manifest.revision,manifest.calculationId,manifest.artifact.sha256);
  if(!file)throw missing();
  return svgDownload(file.bytes,file.filename);
}
export function downloadQaCutPrint(staff:Staff,projectId:number,unitId:number,station:QaStation="cut") {
  const manifest=readManifest(staff,projectId,unitId,station);
  if(!manifest.print)throw missing();
  const print=readQaPrint(database(),manifest.revision,manifest.calculationId,manifest.artifact.sha256,manifest.print.panel);
  if(!print)throw missing();
  return svgDownload(print.bytes,print.metadata.filename);
}
export async function downloadQaScaleSheet(staff:Staff,projectId:number,unitId:number,station:QaStation) {
  const manifest=readManifest(staff,projectId,unitId,station);
  const bytes=await makeQaScaleSheet(manifest);
  return new Response(new Uint8Array(bytes),{headers:{
    "Content-Type":"application/pdf","Content-Disposition":'attachment; filename="'+preflightFor(manifest).scaleTarget.filename+'"',
    "Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
  }});
}
export function acknowledgeQaCut(staff:Staff,projectId:number,unitId:number,key:string|null,input:unknown):QaCutView {
  const requestId=z.uuid().parse(key);
  const command=requestSchema.parse(input);
  return transaction(db=>{
    const manifest=readManifest(staff,projectId,unitId);
    if (command.packageHash!==manifest.packageHash || command.bagId!==manifest.bagId || command.expectedVersion!==manifest.version) {
      throw mismatch("Учебный пакет, мешок или версия изменились. Откройте свежий пакет.");
    }
    const review=readReview(manifest.packageHash);
    if(review?.decision!=="approve" || review.id!==command.reviewId || review.actorId===staff.id) {
      throw mismatch("Нужна проверка именно этой редакции другим сотрудником на учебном участке технолога.");
    }
    // Never share release events, queue state or schema with the real production path.
    db.exec("CREATE TABLE IF NOT EXISTS qa_cut_ack (request_id TEXT PRIMARY KEY, package_hash TEXT UNIQUE NOT NULL, actor INTEGER NOT NULL, event TEXT NOT NULL)");
    const replay=db.prepare("SELECT package_hash,actor,event FROM qa_cut_ack WHERE request_id=?").get(requestId);
    if (replay) {
      if (replay.package_hash!==manifest.packageHash || replay.actor!==staff.id) throw mismatch("Этот ключ подтверждения уже использован для другого пакета.");
      return {manifest,event:JSON.parse(String(replay.event)),review,preflight:preflightFor(manifest)};
    }
    if (db.prepare("SELECT 1 FROM qa_cut_ack WHERE package_hash=?").get(manifest.packageHash)) {
      throw mismatch("Этот учебный пакет уже подтверждён.");
    }
    const event={id:requestId,kind:"cut_start_training" as const,actorId:staff.id,at:new Date().toISOString(),
      packageHash:manifest.packageHash,bagId:manifest.bagId,projectId,unitId,version:manifest.version,release:false as const,reviewId:review.id};
    db.prepare("INSERT INTO qa_cut_ack(request_id,package_hash,actor,event) VALUES(?,?,?,?)")
      .run(requestId,manifest.packageHash,staff.id,JSON.stringify(event));
    return {manifest,event,review,preflight:preflightFor(manifest)};
  });
}
