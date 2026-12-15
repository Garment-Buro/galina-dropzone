import { Client } from "minio";
import { buffer } from "node:stream/consumers";
import { createHash } from "node:crypto";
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
