import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import sharp from "sharp";
import { database,transaction } from "../db";
import { readOriginal } from "../design-originals";
import { resolveRender } from "../design-previews";
import { RequestError } from "../errors";
import type { Job } from "../unit-spec";
import { extraFileBase } from "./projects";
import { referenceFile } from "./assortment";
import type { Staff } from "./auth";

function result(bytes:Uint8Array,type:string,name?:string) {
  return new Response(new Uint8Array(bytes),{headers:{
    "Content-Type":type,"X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox",
    ...(name && {"Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(name)}),
  }});
}
const missing=()=>new RequestError("Производственный файл не найден.",404);
const denied=()=>new RequestError("Нет доступа к исходникам.",403);

export async function jobFile(staff:Staff,unitId:number,path:string[]) {
  const operation=path[0];
  const row=database().prepare("SELECT specification FROM production_units WHERE id=?").get(unitId);
  if (!row) throw missing();
  const job=JSON.parse(String(row.specification)) as Job;
  if (operation==="front" || operation==="back") {
    const id=/^\/api\/design\/render\/([a-f0-9-]+)\//.exec(job.image)?.[1];
    if (id) return result(await resolveRender(id,operation,false,undefined,true),"image/webp");
    const file=database().prepare(`SELECT ${operation} AS bytes FROM partner_constructor_designs WHERE id=?`).get(job.revision);
    if (!file) throw missing();
    return result(file.bytes as Uint8Array,"image/webp");
  }
  if (staff.role==="employee" && !staff.stations.some(s=>["tech","dtf","workshop","cut"].includes(s))) throw denied();
  if (operation==="k52-dxf") {
    if (staff.role==="employee" && !staff.stations.some(s=>["tech","workshop","cut"].includes(s))) throw denied();
    if (!job.k52 || !job.revision) throw missing();
    const file=database().prepare("SELECT filename,bytes FROM constructor_k52_patterns WHERE revision=? AND calculation_id=?")
      .get(job.revision,job.k52.calculationId);
    if (!file) throw missing();
    return result(file.bytes as Uint8Array,"application/dxf",String(file.filename));
  }
  if (operation==="specification") return result(Buffer.from(JSON.stringify(job,null,2)),"application/json",`unit-${unitId}.json`);
  if (operation==="sheet" && (path[1]==="front" || path[1]==="back") && job.layers.some(l=>l.side===path[1] && l.method==="prints")) {
    const snapshot=database().prepare(`SELECT ${path[1]} AS bytes FROM order_artwork WHERE line_id=?`).get(job.lineId);
    if (!snapshot?.bytes) throw missing();
    return result(snapshot.bytes as Uint8Array,"image/svg+xml",`unit-${unitId}-${path[1]}.svg`);
  }
  if (operation==="original") {
    const originalId=job.layers.find(l=>l.uid===path[1])?.originalId;
    if (!originalId) throw missing();
    const source=readOriginal(originalId);
    return result(source.bytes,"image/"+source.format,`unit-${unitId}-${source.sha.slice(0,12)}.${source.format}`);
  }
  throw missing();
}

export function productionFile(staff:Staff,id:number,download:boolean) {
  const patterns=id<extraFileBase;
  if (staff.role==="employee" && !staff.stations.some(s=>["tech","workshop",patterns?"cut":"dtf"].includes(s))) throw denied();
  const source=patterns ? referenceFile(id) : database().prepare(`SELECT f.filename AS name,f.content_type AS contentType,f.bytes,w.plan
    FROM work_files f JOIN work_units w ON w.id=f.unit_id WHERE f.id=?`).get(id-extraFileBase) as
    {name:string;contentType:string;bytes:Uint8Array;plan:string|null}|undefined;
  if (!source) throw missing();
  if (!patterns && staff.role==="employee" && !staff.stations.includes("tech") && !staff.stations.includes("workshop")) {
    if (!("plan" in source && source.plan && JSON.parse(String(source.plan)).specification.print_file_ids.includes(id))) throw denied();
  }
  if (download) return Response.json({url:"/api/production/files/"+id+"/bytes",filename:source.name});
  return result(source.bytes,source.contentType,source.name);
}

export async function storeFile(request:NextRequest,staff:Staff,unitId:number) {
  if (!staff.stations.includes("tech")) throw denied();
  const slot=Number(request.nextUrl.searchParams.get("slot"));
  const limit=16*1024*1024;
  if (!Number.isSafeInteger(slot) || slot<1 || !Number(request.headers.get("content-length")) || Number(request.headers.get("content-length"))>limit+8192)
    throw new RequestError("Выберите файл до 16 МБ.",413);
  const file=(await request.formData()).get("file");
  if (!(file instanceof File) || file.size>limit) throw new RequestError("Проверьте размер файла.");
  const bytes=Buffer.from(await file.arrayBuffer());
  const format=bytes.subarray(0,5).toString()==="%PDF-" ? "pdf" : (await sharp(bytes,{limitInputPixels:40000000}).metadata().catch(()=>null))?.format;
  if (!format || !["jpeg","png","webp","pdf"].includes(format)) throw new RequestError("Выберите PDF, PNG, JPEG или WebP.");
  const type=format==="pdf" ? "application/pdf" : "image/"+format;
  const sha=createHash("sha256").update(bytes).digest("hex");
  return transaction(db=>{
    const unit=db.prepare("SELECT confirmed,lane FROM work_units WHERE id=?").get(unitId);
    if (!unit || unit.confirmed || unit.lane!=="inbox") throw new RequestError("Документы уже зафиксированы.",409);
    const previous=db.prepare("SELECT id,sha FROM work_files WHERE unit_id=? AND slot=?").get(unitId,slot);
    if (previous && previous.sha!==sha) throw new RequestError("Файл уже загружен, повторите через секунду.",409);
    const id=previous?.id ?? db.prepare("INSERT INTO work_files(unit_id,slot,filename,content_type,sha,bytes) VALUES(?,?,?,?,?,?)")
      .run(unitId,slot,file.name.slice(0,160),type,sha,bytes).lastInsertRowid;
    return Response.json({attachment_id:extraFileBase+Number(id),checksum_sha256:sha,size_bytes:bytes.length,content_type:type});
  });
}
