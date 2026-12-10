import type {
  Order, OrderInput, PartnerActivation, PartnerDashboard, PartnerDetailsUpdate, PartnerItem, PartnerItemInput,
  PartnerLink, PartnerProfile, PartnerCredentials, LegacyIdentityId, legacyIdentities, Utm, VisitInput,
} from "@/lib/contracts";
import {
  invalidateStorefrontProfile, readStorefrontProfile, rememberStorefrontProfile, storefrontProfileRevision,
} from "@/lib/storefront-profile-cache";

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

type ProfileResponse = { profile: StorefrontProfile | null };
let loadingProfile: { revision: number; promise: Promise<ProfileResponse> } | undefined;

async function me(signal?: AbortSignal) {
  signal?.throwIfAborted();
  const revision = storefrontProfileRevision();
  if (loadingProfile?.revision !== revision) {
    const promise = request<ProfileResponse>("partner/me").then((response) => {
      if (storefrontProfileRevision() !== revision) throw new DOMException("Profile changed", "AbortError");
      rememberStorefrontProfile(response.profile);
      return response;
    }).finally(() => {
      if (loadingProfile?.promise === promise) loadingProfile = undefined;
    });
    loadingProfile = { revision, promise };
  }

  const { promise } = loadingProfile;
  if (!signal) return promise;
  return new Promise<ProfileResponse>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function refreshProfile<T>(response: T) {
  invalidateStorefrontProfile();
  void me().catch(() => {});
  return response;
}

function afterOrder<T>(response: T) {
  if (readStorefrontProfile()?.profile || loadingProfile) return refreshProfile(response);
  return response;
}

export const api = {
  session: () => request<{ partner: PartnerProfile | null }>("partner/session"),
  me,
  activate: (input: PartnerActivation) => request<{ partner: PartnerProfile }>("partner/activate", input).then(refreshProfile),
  updatePartnerDetails: (input: PartnerDetailsUpdate) =>
    request<{ partner: PartnerProfile }>("partner/details", input).then(refreshProfile),
  login: (input: PartnerCredentials) => request<{ partner: PartnerProfile }>("partner/login", input).then(refreshProfile),
  requestPartnerEmailCode: (email: string, signal?: AbortSignal) =>
    request<{ challengeId: string; resendAt: string }>("partner/email-code/request", { email }, "POST", signal),
  verifyPartnerEmailCode: (challengeId: string, code: string, signal?: AbortSignal) =>
    request<{ account: PartnerProfile }>("partner/email-code/verify", { challengeId, code }, "POST", signal).then(refreshProfile),
  legacyProfiles: () => request<{ profiles: (typeof legacyIdentities)[number][] }>("partner/legacy"),
  loginLegacy: (identityId: LegacyIdentityId) => request<{ partner: PartnerProfile }>("partner/login", { identityId }).then(refreshProfile),
  logout: async (signal?: AbortSignal) => {
    const response = await request<{ ok: true }>("partner/session", undefined, "DELETE", signal);
    signal?.throwIfAborted();
    invalidateStorefrontProfile();
    rememberStorefrontProfile(null);
    return response;
  },
  connectPayout: () => request<{ partner: PartnerProfile }>("partner/profile", { action: "payout" }),
  dashboard: () => request<PartnerDashboard>("partner/dashboard"),
  saveItem: (input: PartnerItemInput) => request<{ item: PartnerItem }>("partner/items", input),
  createLink: (itemId: string, utm: Utm) => request<{ link: PartnerLink }>("partner/links", { itemId, ...utm }),
  recordVisit: (input: VisitInput) => request<{ visitId: string }>("visits", input),
  createOrder: (input: OrderInput) => request<{ order: Order }>("orders", input).then(afterOrder),
  getOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}`),
  payOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}/pay`, {}).then(afterOrder),
};
