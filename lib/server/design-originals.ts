import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { z } from "zod";
import { photoLimit, photoMaxBytes, photoMaxPixels, type Photo } from "@/lib/gb-constructor/photos";
import { database, transaction } from "./db";
import { RequestError } from "./errors";
import { deletePhoto, fetchPhoto, storePhoto } from "./photo-store";

export const uploadCookie = "dropzone_artwork";
type Original = { id: string; width: number; height: number; format: string; sha: string; bytes: Uint8Array; object_key: string | null };
const account = (owner: string) => "account:" + owner;

// A gallery entry can disappear without invalidating a revision or a print job.
// rowid resolves simultaneous additions within the same second in insertion order.
function trimGallery(db: DatabaseSync, scope: string) {
  db.prepare(`UPDATE design_originals SET visible=0 WHERE id IN (
    SELECT id FROM design_originals WHERE uploader=? AND visible=1 ORDER BY rowid DESC LIMIT -1 OFFSET ?
  )`).run(scope, photoLimit);
}

// Hide first. A failed S3 delete is retried at the next upload. A hidden, unclaimed
// row cannot be selected or claimed while the network request is in flight.
async function collectDiscarded() {
  const db = database();
  const rows = db.prepare("SELECT id,object_key FROM design_originals WHERE owner IS NULL AND visible=0 LIMIT 20").all();
  for (const row of rows) {
    if (row.object_key) {
      try { await deletePhoto(String(row.object_key)); }
      catch { continue; }
    }
    db.prepare("DELETE FROM design_originals WHERE id=? AND visible=0 AND owner IS NULL").run(row.id);
  }
}

export function photoGallery(uploader: string, owner?: string) {
  const scope = owner ? account(owner) : uploader;
  return transaction(db => {
    if (owner) {
      db.prepare("UPDATE design_originals SET uploader=? WHERE uploader=? AND owner IS NULL AND visible=1")
        .run(scope, uploader);
    }
    trimGallery(db, scope);
    return db.prepare(`SELECT id AS originalId,width,height FROM design_originals
      WHERE uploader=? AND visible=1 AND (owner IS NULL OR owner=?) ORDER BY rowid`).all(scope, owner ?? null) as Photo[];
  });
}

export async function uploadArtwork(request: Request, uploader: string, owner?: string): Promise<Photo> {
  const scope = owner ? account(owner) : uploader;
  const sizeError = () => new RequestError("Выберите JPEG, PNG или WebP размером до 15 МБ.", 413);
  if (!request.body || Number(request.headers.get("content-length")) > photoMaxBytes) throw sizeError();
  const reader = request.body.getReader();
  const buffers: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    if ((length += value.byteLength) > photoMaxBytes) { await reader.cancel(); throw sizeError(); }
    buffers.push(value);
  }
  if (!length) throw sizeError();
  const bytes = Buffer.concat(buffers);
  const image = sharp(bytes, { limitInputPixels: photoMaxPixels, failOn: "error" });
  const metadata = await image.metadata().catch(() => null);
  if (!metadata || !["png","jpeg","webp"].includes(metadata.format) || (metadata.pages ?? 1) > 1 ||
    Math.max(metadata.width, metadata.height) > 8192) throw new RequestError("Выберите JPEG, PNG или WebP до 50 Мп и 8192 пикселей по стороне.");
  // Extract alpha explicitly so solid red (zero blue) stays valid.
  const alpha = await image.autoOrient().resize(256,256,{fit:"inside"}).ensureAlpha().extractChannel("alpha").raw().toBuffer().catch(() => null);
  if (!alpha?.some(value => value > 0)) throw new RequestError("Пустое или повреждённое изображение.");
  const sha = createHash("sha256").update(bytes).digest("hex");
  const id = randomUUID();
  const { width, height } = metadata.autoOrient;
  const key = await storePhoto(id, bytes, metadata.format);
  try {
    transaction(db => {
      db.exec(`UPDATE design_originals SET visible=0 WHERE owner IS NULL AND uploader NOT LIKE 'account:%'
        AND created_at<datetime('now','-7 days')`);
      const quota = db.prepare(`SELECT count(*) AS n, sum(coalesce(byte_size,length(bytes))) AS size FROM design_originals
        WHERE owner IS NULL AND visible=1 AND created_at>datetime('now','-1 minute')`).get()!;
      if (Number(quota.n) >= 50 || Number(quota.size) + length > 160*1024*1024)
        throw new RequestError("Слишком много загрузок. Попробуйте позже.", 429);
      db.prepare(`INSERT INTO design_originals(id,uploader,width,height,format,sha,bytes,object_key,byte_size) VALUES(?,?,?,?,?,?,?,?,?)`)
        .run(id, scope, width, height, metadata.format, sha, key ? Buffer.alloc(0) : bytes, key, length);
      trimGallery(db, scope);
    });
  } catch (error) {
    if (key) await deletePhoto(key);
    throw error;
  }
  await collectDiscarded();
  return { originalId: id, width, height };
}

async function materialize(row: Original) {
  return row.object_key ? { ...row, bytes: await fetchPhoto(row.object_key, row.sha) } : row;
}

export async function originalForSave(id: string, owner?: string, uploader?: string) {
  // Only a UUID is admissible from a cookie. Account identifiers come from the server session.
  const guest = z.uuid().safeParse(uploader).data;
  const row = database().prepare(`SELECT * FROM design_originals WHERE id=? AND (owner=? OR
    (owner IS NULL AND visible=1 AND uploader IN (?,?)))`)
    .get(id, owner ?? null, owner ? account(owner) : null, guest ?? null) as Original | undefined;
  if (!row) throw new RequestError("Исходник не найден. Загрузите файл заново.", 403);
  return materialize(row);
}

export function claimOriginal(db: DatabaseSync, id: string, owner: string, uploader?: string) {
  const guest = z.uuid().safeParse(uploader).data;
  const result = db.prepare(`UPDATE design_originals SET owner=?, uploader=? WHERE id=? AND (owner=? OR
    (owner IS NULL AND visible=1 AND uploader IN (?,?)))`)
    .run(owner, account(owner), id, owner, account(owner), guest ?? null);
  if (!result.changes) throw new RequestError("Загрузите файл заново.", 409);
  trimGallery(db, account(owner));
}

// Used only after a persisted revision or staff job has been authorized.
export async function readOriginal(id: string) {
  const original = database().prepare("SELECT * FROM design_originals WHERE id=? AND owner IS NOT NULL").get(id) as Original | undefined;
  if (!original) throw new RequestError("Отсутствует исходник.", 404);
  return materialize(original);
}
