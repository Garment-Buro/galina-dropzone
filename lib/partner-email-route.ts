import { routes } from "@/lib/contracts";

const nextPaths = {
  profile: routes.partnerProfile,
  draft: routes.partnerSaveDraft,
  register: routes.register,
  "customer-register": routes.customerBusinessRegistration,
} as const;

export type PartnerEmailNext = keyof typeof nextPaths;

export function readPartnerEmailNext(value: unknown): PartnerEmailNext | undefined {
  if (value === "profile" || value === "draft" || value === "register" || value === "customer-register") return value;
}

export function partnerEmailHref(next?: PartnerEmailNext) {
  const query = new URLSearchParams({ about: "1", step: "email" });
  if (next) query.set("next", next);
  return routes.home + "?" + query;
}

export function partnerEmailDestination(value: unknown) {
  const next = readPartnerEmailNext(value);
  return next ? nextPaths[next] : routes.partner;
}
