import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { database, transaction } from "./db";
import { RequestError } from "./errors";

export const uploadCookie = "dropzone_artwork";
const limit = 8 * 1024 * 1024;
type Original = { id:string; width:number; height:number; format:string; sha:string; bytes:Uint8Array };

export async function uploadArtwork(request:Request, uploader:string,qaPngOwner?:string) {
  const sizeError = () => new RequestError("Загрузи PNG, JPEG или WebP до 8 МБ.",413);
  if (!request.body || Number(request.headers.get("content-length")) > limit) throw sizeError();
  const reader = request.body.getReader();
  const buffers: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    if ((length += value.byteLength) > limit) { await reader.cancel(); throw sizeError(); }
    buffers.push(value);
  }
  if (!length) throw sizeError();
  const bytes = Buffer.concat(buffers);
  const image = sharp(bytes, { limitInputPixels:16_777_216, failOn:"error" });
  const metadata = await image.metadata().catch(()=>null);
  if (!metadata || !["png","jpeg","webp"].includes(metadata.format) || (metadata.pages ?? 1)>1 ||
    Math.max(metadata.width,metadata.height)>8192) throw new RequestError("Проверь формат и размер файла. Допустимо до 16 Мп.");
  if (qaPngOwner && (metadata.format!=="png" || Math.min(metadata.width,metadata.height)<64 ||
    Math.max(metadata.width,metadata.height)>2048)) {
    throw new RequestError("Учебный принт: нужен PNG от 64 до 2048 пикселей по каждой стороне.",422);
  }
  // stats() works on the input channels. Extract alpha explicitly so solid red (zero blue) stays valid.
  const alpha = await image.autoOrient().resize(256,256,{fit:"inside"}).ensureAlpha().extractChannel("alpha").raw().toBuffer().catch(()=>null);
  if (!alpha?.some(value=>value>0)) throw new RequestError("Пустое или повреждённое изображение.");
  const sha = createHash("sha256").update(bytes).digest("hex");
  const {width,height} = metadata.autoOrient;
  const uploaded = (originalId: string) => qaPngOwner ? {originalId,width,height} : {originalId};
  return transaction(db=>{
    db.exec("DELETE FROM design_originals WHERE owner IS NULL AND created_at < datetime('now','-7 days')");
    const previous = qaPngOwner
      ? db.prepare("SELECT id FROM design_originals WHERE sha=? AND uploader=? AND owner=?").get(sha,uploader,qaPngOwner)
      : db.prepare("SELECT id FROM design_originals WHERE sha=? AND uploader=? AND owner IS NULL").get(sha,uploader);
    if(qaPngOwner) {
      const owned=db.prepare("SELECT count(*) n,sum(length(bytes)) size FROM design_originals WHERE owner=? AND uploader=?").get(qaPngOwner,uploader)!;
      if(!previous && (Number(owned.n)>=12 || Number(owned.size)+length>24*1024*1024)) throw new RequestError("Учебный лимит PNG заполнен.",429);
    }
    if (previous) return uploaded(String(previous.id));
    const quota = db.prepare("SELECT count(*) AS n, sum(length(bytes)) AS size FROM design_originals WHERE owner IS NULL AND (uploader=? OR created_at>datetime('now','-1 minute'))").get(uploader)!;
    if (Number(quota.n)>=50 || Number(quota.size)+length>160*1024*1024) throw new RequestError("Слишком много загрузок. Попробуй позже.",429);
    const id = randomUUID();
    db.prepare(`INSERT INTO design_originals(id,uploader,owner,width,height,format,sha,bytes) VALUES(?,?,?,?,?,?,?,?)`)
      .run(id,uploader,qaPngOwner ?? null,width,height,metadata.format,sha,bytes);
    return uploaded(id);
  });
}

export function originalForSave(id:string,owner:string,uploader?:string) {
  const row = database().prepare("SELECT * FROM design_originals WHERE id=? AND (owner=? OR (owner IS NULL AND uploader=?))")
    .get(id,owner,uploader ?? null) as Original | undefined;
  if (!row) throw new RequestError("Исходник не найден. Загрузи файл заново.",403);
  return row;
}

export function claimOriginal(db:DatabaseSync,id:string,owner:string,uploader?:string) {
  const result = db.prepare("UPDATE design_originals SET owner=? WHERE id=? AND (owner=? OR (owner IS NULL AND uploader=?))")
    .run(owner,id,owner,uploader ?? null);
  if (!result.changes) throw new RequestError("Загрузи файл заново.",409);
}

export function qaPngOriginal(id:string,owner:string) {
  const row=database().prepare("SELECT * FROM design_originals WHERE id=? AND owner=? AND uploader=?")
    .get(id,owner,"k52-qa:"+owner) as Original|undefined;
  if(!row) throw new RequestError("Учебный PNG не принадлежит текущему пользователю.",403);
  return row;
}

// Used only after a persisted revision or staff job has been authorized.
export function readOriginal(id:string) {
  const original = database().prepare("SELECT * FROM design_originals WHERE id=? AND owner IS NOT NULL").get(id) as Original | undefined;
  if (!original) throw new RequestError("Отсутствует исходник.",404);
  return original;
}
