// Keep the per-message limits and user-facing hints identical in both consoles.
export const attachmentLimit = 3;
export const attachmentBytes = 5 * 1024 * 1024;
export const attachmentTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const attachmentHint = "До 3 файлов JPG, PNG, WebP или PDF, каждый до 5 МБ.";

export function checkAttachments(files: readonly File[]) {
  if (files.length > attachmentLimit) return attachmentHint;
  for (const file of files) {
    if (!attachmentTypes.includes(file.type) || !file.size || file.size > attachmentBytes) return attachmentHint;
  }
}
