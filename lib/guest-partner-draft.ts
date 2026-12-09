import { z } from "zod";
import { api } from "@/lib/api";
import { getModel } from "@/lib/catalog";
import { garmentColors, inscriptionLimit, sizes, type GarmentDesign } from "@/lib/contracts";

const draftKey = "dropzone:guest-partner-draft";
export const partnerItemNameLimit = 80;

const draftSchema = z.object({
  requestId: z.uuid(),
  name: z.string().trim().min(1).max(partnerItemNameLimit),
  modelId: z.string(),
  color: z.enum(garmentColors.map(({ id }) => id)),
  size: z.enum(sizes),
  inscription: z.string().trim().max(inscriptionLimit),
}).refine(({ modelId, size, color }) => {
  const model = getModel(modelId);
  return model?.sizes.includes(size) && model.colors.includes(color);
});

export function readGuestPartnerDraft() {
  try {
    const raw = sessionStorage.getItem(draftKey);
    if (!raw) return null;
    const result = draftSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function stageGuestPartnerDraft(design: GarmentDesign, name: string, requestId: string) {
  const draft = draftSchema.parse({ ...design, requestId, name });
  sessionStorage.setItem(draftKey, JSON.stringify(draft));
}

export function discardGuestPartnerDraft(requestId: string) {
  if (readGuestPartnerDraft()?.requestId === requestId) sessionStorage.removeItem(draftKey);
}

export async function saveGuestPartnerDraft() {
  const pending = readGuestPartnerDraft();
  if (!pending) return null;
  const { requestId, ...design } = pending;
  const { item } = await api.saveItem({ ...design, draftRequestId: requestId, status: "draft" });
  discardGuestPartnerDraft(requestId);
  return item;
}
