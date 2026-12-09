import type {
  Order, OrderInput, PartnerActivation, PartnerDashboard, PartnerItem, PartnerItemInput,
  PartnerLink, PartnerProfile, PartnerCredentials, LegacyIdentityId, legacyIdentities, Utm, VisitInput,
} from "@/lib/contracts";

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type StorefrontProfile = {
  name: string | null;
  email: string | null;
  orders: (Pick<Order, "id" | "status" | "total"> & { createdAt: string })[];
};

async function request<T>(path: string, body?: object, method = body ? "POST" : "GET", signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      cache: "no-store",
      signal,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Не удалось связаться с сервером. Попробуйте ещё раз.");
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiRequestError(data?.error ?? "Не удалось выполнить действие. Попробуйте ещё раз.", response.status);
  }
  return data as T;
}

export const api = {
  session: () => request<{ partner: PartnerProfile | null }>("partner/session"),
  storefrontProfile: (signal?: AbortSignal) =>
    request<{ profile: StorefrontProfile | null }>("partner/storefront-profile", undefined, "GET", signal),
  activate: (input: PartnerActivation) => request<{ partner: PartnerProfile }>("partner/activate", input),
  login: (input: PartnerCredentials) => request<{ partner: PartnerProfile }>("partner/login", input),
  requestPartnerEmailCode: (email: string, signal?: AbortSignal) =>
    request<{ challengeId: string; resendAt: string }>("partner/email-code/request", { email }, "POST", signal),
  verifyPartnerEmailCode: (challengeId: string, code: string, signal?: AbortSignal) =>
    request<{ account: PartnerProfile }>("partner/email-code/verify", { challengeId, code }, "POST", signal),
  legacyProfiles: () => request<{ profiles: (typeof legacyIdentities)[number][] }>("partner/legacy"),
  loginLegacy: (identityId: LegacyIdentityId) => request<{ partner: PartnerProfile }>("partner/login", { identityId }),
  logout: (signal?: AbortSignal) => request<{ ok: true }>("partner/session", undefined, "DELETE", signal),
  connectPayout: () => request<{ partner: PartnerProfile }>("partner/profile", { action: "payout" }),
  dashboard: () => request<PartnerDashboard>("partner/dashboard"),
  saveItem: (input: PartnerItemInput) => request<{ item: PartnerItem }>("partner/items", input),
  createLink: (itemId: string, utm: Utm) => request<{ link: PartnerLink }>("partner/links", { itemId, ...utm }),
  recordVisit: (input: VisitInput) => request<{ visitId: string }>("visits", input),
  createOrder: (input: OrderInput) => request<{ order: Order }>("orders", input),
  getOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}`),
  payOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}/pay`, {}),
};
