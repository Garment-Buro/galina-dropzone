import type {
  Order, OrderInput, PartnerActivation, PartnerDashboard, PartnerItem, PartnerItemInput,
  PartnerLink, PartnerProfile, PartnerCredentials, LegacyIdentityId, legacyIdentities, Utm, VisitInput,
} from "@/lib/contracts";

async function request<T>(path: string, body?: object, method = body ? "POST" : "GET"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      cache: "no-store",
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Не удалось связаться с сервером. Попробуйте ещё раз.");
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new Error(data?.error ?? "Не удалось выполнить действие. Попробуйте ещё раз.");
  }
  return data as T;
}

export const api = {
  session: () => request<{ partner: PartnerProfile | null }>("partner/session"),
  activate: (input: PartnerActivation) => request<{ partner: PartnerProfile }>("partner/activate", input),
  login: (input: PartnerCredentials) => request<{ partner: PartnerProfile }>("partner/login", input),
  legacyProfiles: () => request<{ profiles: (typeof legacyIdentities)[number][] }>("partner/legacy"),
  loginLegacy: (identityId: LegacyIdentityId) => request<{ partner: PartnerProfile }>("partner/login", { identityId }),
  logout: () => request<{ ok: true }>("partner/session", undefined, "DELETE"),
  connectPayout: () => request<{ partner: PartnerProfile }>("partner/profile", { action: "payout" }),
  dashboard: () => request<PartnerDashboard>("partner/dashboard"),
  saveItem: (input: PartnerItemInput) => request<{ item: PartnerItem }>("partner/items", input),
  createLink: (itemId: string, utm: Utm) => request<{ link: PartnerLink }>("partner/links", { itemId, ...utm }),
  recordVisit: (input: VisitInput) => request<{ visitId: string }>("visits", input),
  createOrder: (input: OrderInput) => request<{ order: Order }>("orders", input),
  getOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}`),
  payOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}/pay`, {}),
};
