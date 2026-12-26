import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import sharp from "sharp";
import { getModel } from "@/lib/catalog";
import type { Job } from "../unit-spec";
import type { ProductionFile, TechCard } from "@/lib/production/types";
import { database, transaction } from "../db";
import { RequestError } from "../errors";
import { initAssortment, list, type Kind } from "./assortment-store";
import { isPilotModel } from "@/lib/production/pilotModels";
import { saveRecord, saveTechCard, savePilotStock } from "./assortment-write";
import { readAssortment } from "./assortment-read";

const editableKinds = new Set<Kind>([
  "model-categories", "product-categories", "models", "products", "fabrics", "fabric-requirements",
  "patterns", "accessory-categories", "accessories", "accessory-requirements", "boxes", "packaging-rules",
]);
type FileRow = { name: string; contentType: string; bytes: Uint8Array };

export function referenceFile(id: number): FileRow | undefined {
  initAssortment();
  return database().prepare(`SELECT name,content_type AS contentType,bytes FROM production_library_files
    WHERE id=? AND kind='pattern'`).get(id) as FileRow | undefined;
}

type PatternFit = Pick<Job, "widthCm" | "heightCm" | "garmentLengthCm" | "sleeveMode">;

export function productionReferences(modelId: string, size: string, fit?: PatternFit): {
  cards: TechCard[]; sizes: {id: number; code: string}[]; files: ProductionFile[]; patternWarning: string | null;
} {
  initAssortment();
  const pilotId = Number(/^garment-buro-(\d+)$/.exec(modelId)?.[1]);
  // Numeric IDs belong only to the immutable constructor bases. Ordinary
  // storefront products use their unique, case-insensitive model code.
  const catalog = getModel(modelId);
  const model = list("models").find(row => row.is_active && (catalog
    ? row.code.toLowerCase() === catalog.id : isPilotModel(pilotId) && row.id === pilotId));
  if (!model) return { cards: [], sizes: [], files: [], patternWarning: catalog
    ? `В ассортименте привяжите активную модель к изделию ${modelId} по коду.`
    : `Для ${modelId} нет активной производственной модели.` };
  const sizes = model.sizes.filter(row => row.is_active).map(row => ({ id: row.id!, code: row.code }));
  const selected = model.sizes.find(row => row.is_active && row.code === size);
  // Specifications pin the revision ID, not the mutable card ID.
  const cards = list("tech-cards").filter(c => c.garment_model_id === model.id).flatMap(card =>
    card.revisions.filter(r => r.status === "published").map(revision => ({
      id: revision.id, revision: revision.revision_number, name: revision.name_snapshot,
      description: revision.description_snapshot, checkpoints: revision.checkpoints,
    })));
  const missing = (patternWarning: string) => ({ cards, sizes, files: [], patternWarning });
  if (!selected?.id) return missing(`У модели ${model.code} нет активного размера ${size}.`);
  const denim = modelId === "rhinestone-denim";
  if (!fit?.widthCm || !fit.garmentLengthCm || (denim ? fit.sleeveMode !== null : !fit.sleeveMode) ||
    (fit.sleeveMode === "height" && !fit.heightCm))
    return missing(`Не хватает мерок для подбора лекала ${model.code} · ${size}. Проверьте ширину, длину, рост и рукав.`);

  // The legacy grid calls the basic cut “standard”, including for jeans.
  // Never substitute garment length for human height or round to a nearby size.
  const sleeve = fit.sleeveMode ?? "standard";
  const variant = denim ? "без рукава" : sleeve === "height" ? "рукав по росту" : "стандартный рукав";
  const growth = fit.heightCm == null ? "рост не указан" : `рост ${fit.heightCm} см`;
  const measurements = `${model.code} · ${size} · ширина ${fit.widthCm} см, длина ${fit.garmentLengthCm} см, ${growth}, ${variant}`;
  const matches = list("patterns").filter(p => {
    if (!p.is_active || p.garment_model_id !== model.id || p.garment_size_id !== selected.id ||
      Number(p.width_cm) !== fit.widthCm || Number(p.length_cm) !== fit.garmentLengthCm || p.sleeve_variant !== sleeve) return false;
    // Legacy height-specific files without a confirmed band need review.
    if (sleeve === "height" && (!p.min_height_cm || !p.max_height_cm)) return false;
    if (fit.heightCm == null) return !p.min_height_cm && !p.max_height_cm;
    const from = p.min_height_cm ?? selected.min_height_cm;
    const to = p.max_height_cm ?? selected.max_height_cm;
    return from && to && Number(from) <= fit.heightCm && fit.heightCm <= Number(to);
  });
  if (!matches.length) return missing(`Нет подходящего лекала для ${measurements}.`);
  if (matches.length !== 1) return missing(`Для ${measurements} найдено несколько лекал. Уточните диапазоны в ассортименте.`);
  const pattern = matches[0];
  const row = database().prepare(`SELECT name,sha256,content_type,length(bytes) AS size_bytes
    FROM production_library_files WHERE kind='pattern' AND id=?`).get(pattern.media_object_id);
  if (!row) return missing(`Не найден файл лекала ${pattern.code} для ${measurements}.`);
  const file: ProductionFile = {
    id: pattern.media_object_id, sha256: String(row.sha256), content_type: String(row.content_type),
    size_bytes: Number(row.size_bytes), card_id: cards[0]?.id ?? null,
    name: `${pattern.code} · ${size} · ${pattern.width_cm} × ${pattern.length_cm} см · ${growth} · ${variant} · ${row.name}`,
  };
  return { cards, sizes, files: [file], patternWarning: null };
}

async function body(request: NextRequest, limit: number) {
  const stream = request.body?.getReader();
  if (!stream) throw new RequestError("Пустой запрос.");
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await stream.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > limit) {
      await stream.cancel();
      throw new RequestError("Слишком большой файл или описание.", 413);
    }
    chunks.push(part.value);
  }
  return new Response(Buffer.concat(chunks), { headers: { "content-type": request.headers.get("content-type") || "" } });
}

async function upload(request: NextRequest, kind: string, staff: number) {
  const data = await (await body(request, 26 * 1024 * 1024)).formData().catch(() => null);
  const file = data?.get("file");
  if (!(file instanceof File) || !file.size || file.size > 25 * 1024 * 1024) throw new RequestError("Загрузите файл до 25 МБ.");
  const name = file.name.replace(/[\x00-\x1f/\\]/g, "_").slice(0, 180) || "file";
  const bytes = Buffer.from(await file.arrayBuffer());
  let contentType: string;
  // PDF originals are private attachments only. Public fields accept decoded
  // raster images, regardless of the user-supplied filename or MIME type.
  if (kind === "pattern" && bytes.subarray(0, 5).toString() === "%PDF-" && bytes.subarray(-1024).includes("%%EOF")) {
    contentType = "application/pdf";
  } else {
    try {
      const image = sharp(bytes, { limitInputPixels: 32_000_000, failOn: "error" });
      const { format, pages } = await image.metadata();
      if (!["png", "jpeg", "webp"].includes(format) || (pages && pages > 1)) throw new Error();
      await image.resize(32, 32, { fit: "inside" }).png().toBuffer();
      contentType = `image/${format}`;
    } catch {
      throw new RequestError(kind === "pattern" ? "Загрузите лекало в PDF, JPEG, PNG или WebP." : "Загрузите JPEG, PNG или WebP.");
    }
  }
  const hash = createHash("sha256").update(bytes).digest("hex");
  const id = Number(database().prepare(`INSERT INTO production_library_files (kind,name,content_type,sha256,bytes,staff_id)
    VALUES (?,?,?,?,?,?)`).run(kind, name, contentType, hash, bytes, staff).lastInsertRowid);
  return Response.json({ id, filename: name, ...(kind === "public" && { url: `/api/production/admin/assortment/media/public/${id}` }) });
}

// The production route verifies session, administrator rights and origin first.
export async function assortment(request: NextRequest, path: string[], staffId: number): Promise<Response | null> {
  if (path[0] !== "admin" || path[1] !== "assortment") return null;
  initAssortment();
  const route = path.slice(2);
  const [kind, sub, id] = route;
  const method = request.method;
  if (kind === "media") {
    if (method === "POST" && route.length === 2 && (sub === "public" || sub === "pattern")) return upload(request, sub, staffId);
    if (method === "GET" && sub === "public" && /^\d+$/.test(id)) {
      const file = database().prepare(`SELECT content_type AS contentType, bytes, name FROM production_library_files
        WHERE id=? AND kind='public'`).get(Number(id)) as FileRow | undefined;
      if (!file) throw new RequestError("Изображение не найдено.", 404);
      return new Response(Buffer.from(file.bytes), { headers: {
        "Content-Type": file.contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      } });
    }
    throw new RequestError("Файл не найден.", 404);
  }

  if (method === "GET") return Response.json(readAssortment(route, request.nextUrl.searchParams));
  if (method === "DELETE" && kind === "products" && route.length === 2 && /^[1-9]\d*$/.test(sub)) {
    if (isPilotModel(Number(sub))) throw new RequestError("Нельзя удалить основу витрины.", 409);
    const version = Number(request.nextUrl.searchParams.get("version"));
    const removed = database().prepare(`DELETE FROM production_assortment WHERE kind='products' AND id=?
      AND json_extract(document, '$.version')=?`).run(Number(sub), version);
    if (!removed.changes) throw new RequestError("Пресет изменился. Обновите список перед удалением.", 409);
    return Response.json({ ok: true });
  }
  if (method === "POST" || method === "PUT") {
    const input = await (await body(request, 2 * 1024 * 1024)).json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new RequestError("Некорректная запись.");
    const saved = transaction(() => {
      if (method === "PUT" && kind === "products" && id === "stock" && route.length === 3)
        return savePilotStock(Number(sub), input, staffId);
      if (method === "POST" && route.length >= 3) return saveTechCard(route, input, staffId);
      if (!editableKinds.has(kind as Kind)) return null;
      if (method === "POST" && route.length === 1) return saveRecord(kind as Kind, null, input, staffId);
      if (method === "PUT" && route.length === 2 && /^[1-9]\d*$/.test(sub)) return saveRecord(kind as Kind, Number(sub), input, staffId);
      return null;
    });
    if (saved) return Response.json(saved);
  }
  throw new RequestError("Неизвестная операция справочника.", 404);
}
