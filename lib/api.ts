import type {
  AccountNotification, CustomerAccount, CustomerAddressInput, CustomerConfiguration, CustomerOrder, CustomerPaymentChange, CustomerPreferences, CustomerSettings,
  NotificationAudience, NotificationUpdate,
  Order, OrderInput, PartnerActivation, PartnerAgreement, PartnerTaxIdentity, PartnerDashboard, PartnerDetailsUpdate, PartnerItem, PartnerItemInput, PartnerLink,
  PartnerProfile, PartnerCredentials, PartnerPayoutAccount, PartnerPayoutChange, LegacyIdentityId, legacyIdentities, PurchaseSelection, StorefrontProfile, Utm, VisitInput,
} from "@/lib/contracts";
import type { ConstructorSave, SavedConstructor } from "@/lib/gb-constructor/snapshot";
import type { ProfileAppearanceUpdate } from "@/lib/profile-appearance";
import {
  invalidateStorefrontProfile, notifyStorefrontSessionChange, readStorefrontProfile, rememberStorefrontProfile, storefrontProfileRevision,
} from "@/lib/storefront-profile-cache";

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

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
    signal?.throwIfAborted();
    throw new Error("Не удалось связаться с сервером. Попробуйте ещё раз.");
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiRequestError(data?.error ?? "Не удалось выполнить действие. Попробуйте ещё раз.", response.status);
  }
  return data as T;
}

export { request as checkoutRequest };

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

function afterSignIn<T>(response: T) {
  notifyStorefrontSessionChange();
  return refreshProfile(response);
}

export const api = {
  getCustomer: (signal?: AbortSignal) =>
    request<{ customer: CustomerAccount | null }>("customer", undefined, "GET", signal),
  customerOrders: (signal?: AbortSignal) =>
    request<{ orders: CustomerOrder[] }>("customer/orders", undefined, "GET", signal),
  customerNotifications: (signal?: AbortSignal) =>
    request<{ notifications: AccountNotification[]; unreadCount: number }>("customer/notifications", undefined, "GET", signal),
  updateCustomerNotifications: (input: NotificationUpdate) =>
    request<{ notifications: AccountNotification[]; unreadCount: number }>("customer/notifications", input),
  customerOrder: (id: string, signal?: AbortSignal) =>
    request<{ order: CustomerOrder }>(`customer/orders/${encodeURIComponent(id)}`, undefined, "GET", signal),
  customerOrderCard: (id: string, signal?: AbortSignal) =>
    request<{ last4: string | null }>(`customer/orders/${encodeURIComponent(id)}/card`, undefined, "GET", signal),
  customerSettings: (signal?: AbortSignal) =>
    request<{ settings: CustomerSettings }>("customer/settings", undefined, "GET", signal),
  saveCustomerAddress: (input: CustomerAddressInput) =>
    request<{ settings: CustomerSettings }>("customer/addresses", input),
  deleteCustomerAddress: (id: string) =>
    request<{ settings: CustomerSettings }>(`customer/addresses/${encodeURIComponent(id)}`, undefined, "DELETE"),
  updateCustomerPreferences: (input: Partial<CustomerPreferences>) =>
    request<{ settings: CustomerSettings }>("customer/preferences", input),
  changeCustomerPaymentMethod: (input: CustomerPaymentChange) =>
    request<{ settings: CustomerSettings }>("customer/payment-methods", input),
  customerConfigurations: (signal?: AbortSignal) =>
    request<{ configurations: CustomerConfiguration[] }>("customer/configurations", undefined, "GET", signal),
  customerConfiguration: (id: string, signal?: AbortSignal) =>
    request<{ configuration: CustomerConfiguration }>(`customer/configurations/${encodeURIComponent(id)}`, undefined, "GET", signal),
  saveCustomerConfiguration: (selection: PurchaseSelection, id?: string) =>
    request<{ configuration: CustomerConfiguration }>("customer/configurations", { id, selection }),
  deleteCustomerConfiguration: (id: string) =>
    request<{ ok: true }>(`customer/configurations/${encodeURIComponent(id)}`, undefined, "DELETE"),
  session: (signal?: AbortSignal) => request<{ partner: PartnerProfile | null }>("partner/session", undefined, "GET", signal),
  me,
  verifyPartnerTax: (input: PartnerTaxIdentity) =>
    request<{ proof: string; npd: boolean }>("partner/check-tax", input),
  requestSigningCode: (input: PartnerAgreement) =>
    request<{ challengeId: string; resendAt: string }>("partner/signing-code", input),
  activate: (input: PartnerActivation) => request<{ partner: PartnerProfile }>("partner/activate", input).then(refreshProfile),
  updatePartnerDetails: (input: PartnerDetailsUpdate) =>
    request<{ partner: PartnerProfile }>("partner/details", input).then(refreshProfile),
  updateProfileAppearance: (input: ProfileAppearanceUpdate) =>
    request<{ partner: PartnerProfile }>("partner/profile-appearance", input).then(refreshProfile),
  login: (input: PartnerCredentials) => request<{ partner: PartnerProfile }>("partner/login", input).then(afterSignIn),
  requestPartnerEmailCode: (email: string, signal?: AbortSignal) =>
    request<{ challengeId: string; resendAt: string }>("partner/email-code/request", { email }, "POST", signal),
  verifyPartnerEmailCode: (challengeId: string, code: string, signal?: AbortSignal) =>
    request<{ account: PartnerProfile }>("partner/email-code/verify", { challengeId, code }, "POST", signal).then(afterSignIn),
  legacyProfiles: () => request<{ profiles: (typeof legacyIdentities)[number][] }>("partner/legacy"),
  loginLegacy: (identityId: LegacyIdentityId) => request<{ partner: PartnerProfile }>("partner/login", { identityId }).then(afterSignIn),
  logout: async (signal?: AbortSignal) => {
    const response = await request<{ ok: true }>("partner/session", undefined, "DELETE", signal);
    signal?.throwIfAborted();
    invalidateStorefrontProfile();
    rememberStorefrontProfile(null);
    notifyStorefrontSessionChange();
    return response;
  },
  requestPayoutCode: (change: PartnerPayoutChange) => request<{ challengeId: string }>("partner/payout-code", change),
  payoutAccounts: (signal?: AbortSignal) =>
    request<{ accounts: PartnerPayoutAccount[] }>("partner/payout-accounts", undefined, "GET", signal),
  removeLegacyPayoutMask: (id: string) =>
    request<{ accounts: PartnerPayoutAccount[]; partner: PartnerProfile }>(`partner/payout-masks/${encodeURIComponent(id)}`, undefined, "DELETE"),
  changePayoutAccount: (input: { change: PartnerPayoutChange; challengeId: string; code: string }) =>
    request<{ accounts: PartnerPayoutAccount[]; partner: PartnerProfile }>("partner/payout-accounts", input),
  dashboard: () => request<PartnerDashboard>("partner/dashboard"),
  partnerNotifications: (signal?: AbortSignal) =>
    request<{ notifications: AccountNotification[]; unreadCount: number }>("partner/notifications", undefined, "GET", signal),
  updatePartnerNotifications: (input: NotificationUpdate) =>
    request<{ notifications: AccountNotification[]; unreadCount: number }>("partner/notifications", input),
  partnerConstructor: (id: string, signal?: AbortSignal) =>
    request<SavedConstructor | { legacy: true }>(`partner/constructor/${encodeURIComponent(id)}`, undefined, "GET", signal),
  savePartnerConstructor: (input: ConstructorSave) =>
    request<{ item: SavedConstructor["item"]; revision: string }>("partner/constructor", input),
  saveItem: (input: PartnerItemInput) => request<{ item: PartnerItem }>("partner/items", input),
  createLink: (itemId: string, utm: Utm) => request<{ link: PartnerLink }>("partner/links", { itemId, ...utm }),
  recordVisit: (input: VisitInput) => request<{ visitId: string }>("visits", input),
  createOrder: (input: OrderInput & { expectedEmail: string }) => request<{ order: Order }>("orders", input).then(afterOrder),
  getOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}`),
  payOrder: (id: string) => request<{ order: Order }>(`orders/${encodeURIComponent(id)}/pay`, {}).then(afterOrder),
};
