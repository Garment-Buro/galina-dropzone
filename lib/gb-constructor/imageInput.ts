import type { UploadedImage } from "./types";
const PROJECT_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

export const CONSTRUCTOR_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

// The HttpOnly upload session survives guest → account sign-in. Concurrent files share its creation.
let preparing: Promise<Response> | undefined;
async function preserveOriginal(file:File,signal?:AbortSignal):Promise<string> {
  const session = await (preparing ??= fetch("/api/design/session",{method:"POST"}).finally(()=>{ preparing=undefined; }));
  if (!session.ok) throw new Error("Не удалось начать загрузку.");
  const response = await fetch("/api/design/original",{method:"POST",body:file,signal});
  const data = await response.json().catch(()=>null);
  if (!response.ok || !data?.originalId) throw new Error(data?.error ?? "Не удалось сохранить оригинал изображения.");
  return data.originalId;
}

/** Local input owns both browser resources until completion or editor cancellation. */
export function readUploadedImage(
  file: File,
  signal?: AbortSignal,
): Promise<UploadedImage> {
  return new Promise((resolve, reject) => {
    if (
      !CONSTRUCTOR_IMAGE_ACCEPT.split(",").includes(file.type) ||
      file.size > PROJECT_IMAGE_MAX_BYTES ||
      file.size === 0
    ) {
      reject(new RangeError("Выберите JPEG, PNG или WebP размером до 8 МБ."));
      return;
    }
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const reader = new FileReader();
    let image: HTMLImageElement | null = null,
      settled = false,
      readComplete = false;
    const finish = (error: unknown, result?: UploadedImage) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", abort);
      reader.onload = null;
      reader.onerror = null;
      reader.onabort = null;
      if (image) {
        image.onload = null;
        image.onerror = null;
        if (error) image.src = "";
      }
      if (error) {
        if (!readComplete) reader.abort();
        reject(error);
      } else resolve(result!);
    };
    const abort = () =>
      finish(signal?.reason ?? new DOMException("Canceled", "AbortError"));
    signal?.addEventListener("abort", abort, { once: true });
    reader.onload = () => {
      if (settled) return;
      readComplete = true;
      const src = String(reader.result || "");
      image = new Image();
      image.onload = () => {
        if (settled) return;
        const width = image!.naturalWidth,
          height = image!.naturalHeight;
        if (
          width < 1 ||
          height < 1 ||
          width > 8192 ||
          height > 8192 ||
          width * height > 16_777_216
        ) {
          finish(
            new RangeError(
              "Изображение должно быть не больше 8192 пикселей по стороне и 16 мегапикселей.",
            ),
          );
          return;
        }
        // Preserve the uploaded aspect ratio and transparency in the DropZone draft.
        const factor = Math.min(1, 960 / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * factor));
        canvas.height = Math.max(1, Math.round(height * factor));
        const context = canvas.getContext("2d");
        if (!context) { finish(new Error("Не удалось подготовить изображение.")); return; }
        context.drawImage(image!, 0, 0, canvas.width, canvas.height);
        const preview = canvas.toDataURL("image/webp", .9);
        void preserveOriginal(file,signal).then(originalId=>finish(null,{src:preview,width,height,originalId}),finish);
      };
      image.onerror = () =>
        finish(
          new Error("Не удалось прочитать изображение. Выберите другой файл."),
        );
      image.src = src;
    };
    reader.onerror = () =>
      finish(reader.error ?? new Error("Не удалось прочитать файл."));
    reader.onabort = () => finish(new DOMException("Canceled", "AbortError"));
    reader.readAsDataURL(file);
  });
}
