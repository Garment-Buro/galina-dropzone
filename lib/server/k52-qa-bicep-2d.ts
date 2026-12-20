import { createHash } from "node:crypto";
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import { k52DimensionsSchema,sameK52Dimensions,type K52Selection } from "@/lib/gb-constructor/k52-dimensions";
import { RequestError } from "./errors";

const hash=(value:Uint8Array)=>createHash("sha256").update(value).digest("hex");
const path=z.string().max(120_000).regex(/^M-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?(?:L-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?){2,}Z$/);
const previewSchema=z.object({
    calculationId:z.string().regex(/^[0-9a-f]{64}$/), dimensions:k52DimensionsSchema, release:z.literal(false),
    allView:z.tuple([z.number(),z.number(),z.number().positive(),z.number().positive()]),
    pieces:z.array(z.object({id:z.string().regex(/^[a-z0-9_]{1,60}$/),cut:path,seam:path.nullable()})).length(11),
    bicepAudit:z.object({mode:z.literal("qa-2d-only"),stationMm:z.literal(50),sleeves:z.array(z.object({
        piece:z.enum(["sleeve1","sleeve2"]),dxf_width_mm:z.number(),target_width_mm:z.number(),
    })).length(2)}).optional(),
    hemAudit:z.object({mode:z.literal("qa-only"),dxf_hem_change_mm:z.number(),chest_control_drift_mm:z.number()}).optional(),
});
export type Qa2dArchive = {filename:string; sha256:string; dxfSha256:string; bytes:Uint8Array};
export function freezeQaBicep2d(input:unknown,selection:K52Selection,dxf:Uint8Array):Qa2dArchive {
    const parsed=previewSchema.safeParse(input);
    if(!parsed.success || parsed.data.calculationId!==selection.calculationId ||
        !sameK52Dimensions(parsed.data.dimensions, selection.dimensions) ||
        new Set(parsed.data.pieces.map(p=>p.id)).size!==11 ||
        (Boolean(selection.dimensions.bicepMm) && (!parsed.data.bicepAudit ||
            new Set(parsed.data.bicepAudit.sleeves.map(s=>s.piece)).size!==2 ||
            parsed.data.bicepAudit.sleeves.some(s=>Math.abs(s.dxf_width_mm-s.target_width_mm)>.001))) ||
        (Boolean(selection.dimensions.hemMm) && (!parsed.data.hemAudit ||
            Math.abs(parsed.data.hemAudit.dxf_hem_change_mm-(selection.dimensions.hemMm ?? 0))>.05 ||
            Math.abs(parsed.data.hemAudit.chest_control_drift_mm)>.001))) {
        throw new RequestError("Проверенная 2D-схема не соответствует этому DXF. Повторите расчёт.",409);
    }
    const [x,y,w,h]=parsed.data.allView;
    const captionHeight=44;
    const contours=parsed.data.pieces.map(p=>`<g id="${p.id}"><path d="${p.cut}" stroke="#111"/>${
        p.seam ? `<path d="${p.seam}" stroke="#154fa8" stroke-dasharray="6 4"/>` : ""}</g>`).join("");
    const bytes=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y-captionHeight} ${w} ${h+captionHeight}"><title>K52 QA 2D ONLY - DO NOT CUT</title><text x="${x+12}" y="${y-15}" font-size="18">K52 QA 2D ONLY / RELEASE=false / DO NOT CUT</text><g fill="none" stroke-width="1.5">${contours}</g></svg>`);
    return { filename:"K52-QA-FROZEN-2D-DO-NOT-CUT.svg",sha256:hash(bytes),dxfSha256:hash(dxf),bytes };
}
export function storeQaBicep2d(db:DatabaseSync,revision:string,calculationId:string,artifact:Qa2dArchive) {
    db.exec("CREATE TABLE IF NOT EXISTS qa_k52_pattern_2d (revision TEXT PRIMARY KEY, calculation_id TEXT NOT NULL, filename TEXT NOT NULL, sha TEXT NOT NULL, dxf_sha TEXT NOT NULL, bytes BLOB NOT NULL)");
    db.prepare("INSERT INTO qa_k52_pattern_2d(revision,calculation_id,filename,sha,dxf_sha,bytes) VALUES(?,?,?,?,?,?)")
      .run(revision,calculationId,artifact.filename,artifact.sha256,artifact.dxfSha256,artifact.bytes);
}
export function readQaBicep2d(db:DatabaseSync,revision:string,calculationId:string,dxfSha256:string):Qa2dArchive|null {
    if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='qa_k52_pattern_2d' AND type='table'").get())return null;
    const row=db.prepare("SELECT filename,sha,dxf_sha,bytes FROM qa_k52_pattern_2d WHERE revision=? AND calculation_id=?").get(revision,calculationId);
    if(!row || !(row.bytes instanceof Uint8Array) || row.dxf_sha!==dxfSha256 || row.sha!==hash(row.bytes))return null;
    return { filename:String(row.filename),sha256:String(row.sha),dxfSha256,bytes:row.bytes };
}
