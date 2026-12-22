import { Client } from "minio";
import { buffer } from "node:stream/consumers";
import { createHash, randomUUID } from "node:crypto";
import type { PhotoSide, PhotoStudio } from "@/lib/partner-release";
import { database, transaction } from "./db";
import { RequestError } from "./errors";

const bucket = process.env.DROPZONE_MINIO_BUCKET || "dropzone-artwork";
const endpoint = process.env.DROPZONE_MINIO_ENDPOINT;
const unavailable = () => new RequestError("Хранилище фото временно недоступно. Попробуйте ещё раз.", 503);
let connected: Promise<Client> | undefined;

async function connect() {
  const accessKey = process.env.DROPZONE_MINIO_ACCESS_KEY;
  const secretKey = process.env.DROPZONE_MINIO_SECRET_KEY;
  if (!endpoint || !accessKey || !secretKey) throw unavailable();
  const url = new URL(endpoint);
  if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/") throw unavailable();
  const client = new Client({
    endPoint: url.hostname, port: Number(url.port) || (url.protocol === "https:" ? 443 : 80),
    useSSL: url.protocol === "https:", accessKey, secretKey, region: "us-east-1",
  });
  if (!await client.bucketExists(bucket)) {
    // Another server may have created the bucket concurrently.
    await client.makeBucket(bucket).catch(async error => {
      if (!await client.bucketExists(bucket)) throw error;
    });
  }
  return client;
}

async function withStore<T>(work: (client: Client) => Promise<T>) {
  try {
    connected ??= connect();
    return await work(await connected);
  } catch (error) {
    connected = undefined;
    console.error("MinIO", error instanceof Error ? error.name : "request failed");
    throw unavailable();
  }
}

export async function storePhoto(id: string, bytes: Buffer, format: string) {
  // Existing local installs without object storage keep using the SQLite BLOB column.
  if (!endpoint) return null;
  const key = `originals/${id}`;
  await withStore(client => client.putObject(bucket, key, bytes, bytes.length, { "Content-Type": "image/" + format }));
  return key;
}

export function fetchPhoto(key: string, sha: string) {
  return withStore(async client => {
    const bytes = await buffer(await client.getObject(bucket, key));
    if (createHash("sha256").update(bytes).digest("hex") !== sha) throw unavailable();
    return bytes;
  });
}

export function deletePhoto(key: string) {
  return withStore(client => client.removeObject(bucket, key));
}

// Generated card photos have their own lifecycle, independent of uploaded originals.
export function photoStudio(revision:string):PhotoStudio {
  const studio:PhotoStudio = {enabled:Boolean(process.env.NEXUSAPI_API_KEY?.trim()),latest:{},selected:{}};
  const rows = database().prepare(`SELECT id,side,selected,created,failed,task,image IS NOT NULL AS ready
    FROM card_photos WHERE revision=? ORDER BY rowid DESC`).all(revision);
  for (const row of rows) {
    const side = row.side as PhotoSide;
    if (row.selected) studio.selected[side] = String(row.id);
    const age = Date.now()-Number(row.created);
    studio.latest[side] ??= {
      id:String(row.id),selected:Boolean(row.selected),
      state:row.ready ? "ready" : row.failed || age>3600000 ? "failed" :
        !row.task && age>45000 ? "retry" : "pending",
    };
  }
  return studio;
}

function limit(value:string|undefined,fallback:number) {
  const count = Number(value);
  return Number.isSafeInteger(count) && count>=0 ? count : fallback;
}

export function reservePhoto(owner:string,revision:string,side:PhotoSide,previous:string|null) {
  return transaction(db=>{
    const current = photoStudio(revision).latest[side];
    if ((current?.id ?? null)!==previous || current?.state==="pending") return;
    if (current?.state==="retry") return current.id;
    const counts = db.prepare(`SELECT count(*) AS total,count(*) FILTER (WHERE owner=?) AS personal
      FROM card_photos WHERE created>?`).get(owner,Date.now()-86400000)!;
    if (Number(counts.personal)>=limit(process.env.NEXUS_PARTNER_DAILY_LIMIT,5) ||
        Number(counts.total)>=limit(process.env.NEXUS_DAILY_LIMIT,50))
      throw new RequestError("Достигнут лимит генераций за сутки. Попробуй позже.",429);
    const id = randomUUID();
    db.prepare("INSERT INTO card_photos(id,owner,revision,side,created) VALUES(?,?,?,?,?)")
      .run(id,owner,revision,side,Date.now());
    return id;
  });
}

export function selectPhoto(revision:string,side:PhotoSide,id:string,select:boolean) {
  transaction(db=>{
    if (select) {
      db.prepare("UPDATE card_photos SET selected=0 WHERE revision=? AND side=? AND selected=1").run(revision,side);
    }
    const result = db.prepare(`UPDATE card_photos SET selected=? WHERE revision=? AND side=? AND id=? AND image IS NOT NULL`)
      .run(Number(select),revision,side,id);
    if (!result.changes) throw new RequestError("Фото недоступно.",404);
  });
}

export function photoImage(id:string,owner?:string) {
  const row = database().prepare(`SELECT p.image FROM card_photos p
    JOIN partner_constructor_designs d ON d.id=p.revision JOIN partner_items i ON i.id=d.item_id
    WHERE p.id=? AND d.current=1 AND (i.partner_id=? OR (p.selected=1 AND i.status='published'))`)
    .get(id,owner ?? null);
  if (!row?.image) throw new RequestError("Фото недоступно.",404);
  return new Uint8Array(row.image as Uint8Array);
}
