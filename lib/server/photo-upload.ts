import { randomUUID } from "node:crypto";
import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { photoMaxBytes, photoPartBytes, type Photo } from "@/lib/gb-constructor/photos";
import { RequestError } from "./errors";

const sizeError = () => new RequestError("Выберите JPEG, PNG или WebP размером до 15 МБ.", 413);
const restart = () => new RequestError("Загрузка прервалась. Выберите фото ещё раз.", 409);
const busy = () => new RequestError("Слишком много загрузок. Попробуйте позже.", 429);

// Bound full-size buffers and Sharp/MinIO work together, including direct POSTs.
let active = 0;
async function withSaveSlot(save: () => Promise<Photo>) {
  if (active >= 2) throw busy();
  active++;
  try { return await save(); } finally { active--; }
}

async function readBody(request: Request, limit: number) {
  if (!request.body || Number(request.headers.get("content-length")) > limit) throw sizeError();
  const reader = request.body.getReader();
  const buffers: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    if ((length += value.byteLength) > limit) { await reader.cancel(); throw sizeError(); }
    buffers.push(value);
  }
  if (!length) throw sizeError();
  return Buffer.concat(buffers, length);
}

// Each pending file has a private descriptor in the single Next.js server.
// Unlink immediately so even a process restart releases unfinished uploads.
type Pending = { uploader: string; owner?: string; total: number; offset: number; fd: number; timer: NodeJS.Timeout };
const pending = new Map<string, Pending>();

function discard(id: string) {
  const item = pending.get(id);
  if (!item) return;
  pending.delete(id);
  clearTimeout(item.timer);
  closeSync(item.fd);
}

function begin(uploader: string, owner: string | undefined, total: number) {
  if (pending.size >= 8 || [...pending.values()].filter(item => item.uploader === uploader).length >= 2) {
    throw busy();
  }
  const id = randomUUID();
  const path = join(tmpdir(), "dropzone-" + randomUUID());
  const fd = openSync(path, "wx+", 0o600);
  try { unlinkSync(path); } catch (error) { closeSync(fd); throw error; }
  const timer = setTimeout(() => discard(id), 5 * 60_000).unref();
  pending.set(id, { uploader, owner, total, offset: 0, fd, timer });
  return id;
}

export async function receivePhoto(request: Request, uploader: string, owner: string | undefined, save: (bytes: Buffer) => Promise<Photo>) {
  const range = request.headers.get("content-range");
  const id = request.headers.get("x-upload-id");
  if (range === null && id === null) return withSaveSlot(async () => save(await readBody(request, photoMaxBytes)));
  const match = /^bytes (\d{1,8})-(\d{1,8})\/(\d{1,8})$/.exec(range ?? "");
  if (!match) throw restart();
  const [, start, last, total] = match.map(Number);
  if (total > photoMaxBytes) throw sizeError();
  const end = Math.min(start + photoPartBytes, total);
  if (total <= photoPartBytes || start >= total || last !== end - 1 || (start === 0) !== (id === null)) throw restart();
  const part = await readBody(request, end - start);
  if (part.length !== end - start) throw restart();

  // No await between checking the offset and claiming the next range.
  const uploadId = id ?? begin(uploader, owner, total);
  const item = pending.get(uploadId);
  if (!item || item.uploader !== uploader || item.owner !== owner || item.offset !== start || item.total !== total) throw restart();
  try {
    if (writeSync(item.fd, part, 0, part.length, start) !== part.length) throw restart();
    item.offset = end;
    if (end < total) {
      item.timer.refresh();
      return { uploadId };
    }
    return await withSaveSlot(async () => {
      const bytes = readFileSync(item.fd);
      if (bytes.length !== total) throw restart();
      discard(uploadId);
      return save(bytes);
    });
  } catch (error) {
    discard(uploadId);
    throw error;
  }
}
