import { photoLimit, photoMaxBytes, photoPath, type Photo } from "./photos";
import type { HardwareVariant } from "./types";

export const CONSTRUCTOR_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
const sizeError = "Выберите JPEG, PNG или WebP размером до 15 МБ.";

// The HttpOnly session also binds guest uploads across sign-in. Share the
// in-flight request so React remounts cannot issue competing guest cookies.
let preparing: Promise<Photo[]> | undefined;
export function openPhotoSession() {
  return preparing ??= fetch("/api/design/session", { method: "POST" }).then(async response => {
    if (!response.ok) throw new Error("Не удалось открыть галерею. Попробуйте ещё раз.");
    return (await response.json()).photos as Photo[];
  }).finally(() => { preparing = undefined; });
}

export async function uploadPhoto(file: File, signal: AbortSignal): Promise<Photo> {
  if (!CONSTRUCTOR_IMAGE_ACCEPT.split(",").includes(file.type) || !file.size || file.size > photoMaxBytes) {
    throw new RangeError(sizeError);
  }
  // Send the original once. Never compress it via canvas or embed it in a draft.
  const response = await fetch("/api/design/original", { method: "POST", body: file, signal });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.originalId) {
    throw new Error(result?.error ?? (response.status === 413 ? sizeError : "Не удалось загрузить фото. Попробуйте ещё раз."));
  }
  return result;
}

export function asPrint({ originalId, width, height }: Photo): HardwareVariant {
  const scale = 72 / Math.max(width, height);
  return {
    id: "photo_" + originalId, categoryId: "prints", name: "Фото", originalId,
    src: photoPath(originalId), price: 0, defaultWidth: width * scale, defaultHeight: height * scale,
    minSizeMm: 10, maxSizeMm: 300, isCustom: true,
  };
}

export function numbered(prints: HardwareVariant[]) {
  return prints.map((print, index) => ({ ...print, name: "Фото " + (index + 1) }));
}

// Restoring a historical design must never remove its layers just because
// newer uploads now occupy the gallery. Fill unused slots in upload order.
export function restoredGallery(variants: HardwareVariant[], gallery: Photo[]) {
  const saved = variants.filter(print => !print.text);
  const available = gallery.filter(photo => !saved.some(print => print.originalId === photo.originalId));
  const recent = available.slice(Math.max(0, available.length - Math.max(0, photoLimit - saved.length)));
  const rank = (print: HardwareVariant) => gallery.findIndex(photo => photo.originalId === print.originalId);
  return numbered([...saved, ...recent.map(asPrint)].sort((a, b) => rank(a) - rank(b)));
}
