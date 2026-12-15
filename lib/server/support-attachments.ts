import type { NextRequest } from "next/server";
import { attachmentBytes, attachmentHint, attachmentLimit, checkAttachments } from "@/lib/support/attachments";
import { database } from "./db";
import { RequestError } from "./errors";

export type TicketUpload = { name: string; mime: string; bytes: Buffer };

function sniff(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
}

// Limit the stream before the multipart parser buffers it. Requests without
// a Content-Length (for instance through a proxy) get exactly the same cap.
async function boundedBody(request: NextRequest, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError("Пустое сообщение.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks, size);
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new RequestError("Сообщение слишком большое.", 413);
    }
    chunks.push(value);
  }
}

export async function ticketPayload(request: NextRequest): Promise<{ data: unknown; files: TicketUpload[] }> {
  const type = request.headers.get("content-type") ?? "";
  const multipart = type.startsWith("multipart/form-data");
  if (!multipart && !type.startsWith("application/json")) throw new RequestError("Ожидается сообщение или форма.", 415);
  const bytes = await boundedBody(request, 64 * 1024 + (multipart ? attachmentBytes * attachmentLimit : 0));
  try {
    if (!multipart) return { data: JSON.parse(bytes.toString("utf8")), files: [] };
    const form = await new Response(new Uint8Array(bytes), { headers: { "content-type": type } }).formData();
    const parts = form.getAll("file");
    const files = parts.filter((value): value is File => typeof value !== "string");
    if (files.length !== parts.length || checkAttachments(files)) throw new RequestError(attachmentHint);
    const uploads: TicketUpload[] = [];
    for (const file of files) {
      const content = Buffer.from(await file.arrayBuffer());
      const mime = sniff(content);
      if (mime !== file.type) throw new RequestError("Проверь формат вложенного файла.");
      const base = file.name.replace(/[\u0000-\u001f\u007f/\\:"<>|?*\u202a-\u202e]/g, "_")
        .replace(/\.[^.]*$/, "").slice(0, 120).trim() || "attachment";
      const extension = mime === "application/pdf" ? "pdf" : mime.split("/")[1];
      uploads.push({ name: base + "." + extension, mime, bytes: content });
    }
    return { data: JSON.parse(String(form.get("payload"))), files: uploads };
  } catch (reason) {
    if (reason instanceof RequestError) throw reason;
    throw new RequestError("Не удалось прочитать сообщение.");
  }
}

export function storeTicketFiles(ticketId: number, messageId: number | null, files: TicketUpload[]) {
  const insert = database().prepare(`INSERT INTO support_attachments(ticket_id, message_id, name, mime, bytes)
    VALUES (?, ?, ?, ?, ?)`);
  for (const { name, mime, bytes } of files) insert.run(ticketId, messageId, name, mime, bytes);
}

export function ticketFiles(ticketId: number, messageId: number | null) {
  return database().prepare(`SELECT id, name, length(bytes) size FROM support_attachments
    WHERE ticket_id = ? AND message_id IS ? ORDER BY id`).all(ticketId, messageId);
}

// The caller has already checked the thread owner. Re-check visibility for
// the specific file, including direct download links to internal notes.
export function ticketDownload(ticketId: number, fileId: number, staff: boolean) {
  const file = database().prepare(`SELECT f.bytes, f.mime, f.name FROM support_attachments f
    LEFT JOIN support_messages m ON m.id = f.message_id AND m.ticket_id = f.ticket_id
    WHERE f.ticket_id = ? AND f.id = ? AND (? OR f.message_id IS NULL OR m.visibility = 'public')`)
    .get(ticketId, fileId, Number(staff)) as { bytes: Uint8Array; mime: string; name: string } | undefined;
  if (!file) throw new RequestError("Файл не найден.", 404);
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name).replaceAll("'", "%27"),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
