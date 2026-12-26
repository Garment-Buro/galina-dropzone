import type { CheckoutDetails, CheckoutInput, PaymentMethod } from "@/lib/checkout";
import type { ProfileAppearance } from "@/lib/profile-appearance";

export const sizes = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export type Size = (typeof sizes)[number];
export const garmentColors = [
  { id: "black", name: "Чёрный", hex: "#222222" },
  { id: "graphite", name: "Графит", hex: "#575653" },
  { id: "sand", name: "Песочный", hex: "#bba990" },
  { id: "milk", name: "Молочный", hex: "#e2dfd5" },
  { id: "indigo", name: "Индиго", hex: "#26364e" },
] as const;
export type GarmentColor = (typeof garmentColors)[number]["id"];
export const inscriptionLimit = 48;
export const orderQuantityLimit = 10;
export const letteringLimit = 4;
export const letteringFonts = ["grotesk", "college", "script", "gothic", "antiqua"] as const;
export type LetteringFont = (typeof letteringFonts)[number];

export interface Lettering {
  text: string;
  font: LetteringFont;
  color: string;
  x: number;
  y: number;
  scale: number;
}

export type FieldStyle = Pick<import("./gb-constructor/types").TextDecoration, "fontId" | "color">;
export type FieldStyles = Record<string, FieldStyle>;

/** Centre and dimensions, in percentages of the flat photograph. */
export type FieldBox = { x: number; y: number; width: number; height: number; rotation: number };
export type ProductTextField = FieldStyle & {
  id: string;
  side: "front" | "back";
  example: string;
  maxLength: number;
  box: FieldBox;
};

export interface ProductCustomization {
  color: GarmentColor;
  lettering: Lettering[];
  fields?: Record<string, string>;
  fieldStyles?: FieldStyles;
}

export interface GarmentModel {
  id: string;
  name: string;
  description: string;
  image: string;
  price: number;
  sizes: readonly Size[];
  colors: readonly GarmentColor[];
  defaultColor: GarmentColor;
}

export interface GarmentDesign {
  modelId: string;
  color: GarmentColor;
  size: Size;
  inscription: string;
}

export interface ProductBatch {
  total?: number;
  remaining: number;
}

export interface PurchaseFit {
  /** Physical length. Older configurations only have lengthCm, the wearer’s height. */
  garmentLengthCm?: number;
  sleeveMode: "standard" | "height";
  lengthCm: number;
  widthCm: number;
}

export interface Product {
  fitGuide?: import("./gb-constructor/fit-guide").FitGuide;
  slug: string;
  source: "catalog" | "partner";
  constructorDesignId?: string;
  coverSide?: "front" | "back";
  cardPhotos?: Partial<Record<"front" | "back", string>>;
  textFields?: ProductTextField[];
  name: string;
  description: string;
  image: string;
  price: number;
  modelId: string;
  sizes: readonly Size[];
  defaultSize?: Size;
  defaultFit?: PurchaseFit;
  stockBySize?: Partial<Record<Size, number>>;
  color: GarmentColor;
  inscription: string;
  lettering?: Lettering[];
}

export const legacyIdentities = [
  { id: "adult", name: "Алекс Смирнов", age: 21 },
  { id: "minor", name: "Алекс Смирнов", age: 16 },
] as const;
export type LegacyIdentityId = (typeof legacyIdentities)[number]["id"];
export type VerificationMethod = "fns" | "bank" | "gosuslugi" | "support";
export const taxStatuses = { person: "Физлицо", self: "Самозанятый", ip: "ИП" } as const;
export type TaxStatus = keyof typeof taxStatuses;
// Previously signed profiles can still have "person" as their stored status.
export const registrationTaxStatuses = ["self", "ip"] as const satisfies readonly TaxStatus[];
export type RegistrationTaxStatus = (typeof registrationTaxStatuses)[number];
export interface PartnerProfile extends ProfileAppearance {
  identityId: string;
  name: string | null;
  email: string | null;
  verifiedEmail: boolean;
  profileComplete: boolean;
  birthDate: string | null;
  age: number | null;
  verificationMethod: VerificationMethod | null;
  taxStatus: TaxStatus | null;
  offerAcceptedAt: string | null;
  dataAcceptedAt: string | null;
  parentConsent: boolean;
  selfEmployedVerified: boolean;
  payoutLast4: string | null;
  payoutReady?: boolean;
  payoutAgreement?: boolean;
  payoutAccountCount?: number;
}

export interface StorefrontProfile extends ProfileAppearance {
  email: string | null;
  businessProfile: boolean;
  orders: (Pick<Order, "id" | "status" | "total"> & { createdAt: string })[];
}

export interface CustomerAccount extends ProfileAppearance {
  email: string;
  businessProfile: boolean;
}

export interface CustomerAddress {
  id: string;
  label: string;
  address: string;
  destination?: { city: import("./checkout").City; pointCode?: string; street?: string };
}

export type CustomerAddressInput = Omit<CustomerAddress, "id"> & { id?: string };

export interface CustomerPreferences {
  preferredPayment: PaymentMethod | null;
  orderNotifications: boolean;
}

export interface CustomerSettings extends CustomerPreferences {
  addresses: CustomerAddress[];
  savedPaymentMethods: PaymentMethod[];
  paymentWidget?: boolean;
  contact?: { name: string; phone: string };
}

export type CustomerPaymentChange =
  | { action: "save"; method: PaymentMethod; previousMethod?: PaymentMethod; preferred: boolean }
  | { action: "delete"; method: PaymentMethod };

export interface PartnerCredentials {
  email: string;
  password: string;
}

export interface PartnerDetails extends PartnerCredentials {
  name: string;
  birthDate: string;
}

export const payoutAccountLimit = 3;

export interface PartnerPayoutDetails {
  bankBik: string;
  accountNumber: string;
}

export interface PartnerPayoutAccount {
  id: string;
  last4: string;
  primary: boolean;
  complete?: boolean;
}

export type PartnerPayoutChange =
  | ({ action: "add" | "edit"; id: string } & PartnerPayoutDetails)
  | { action: "primary" | "delete"; id: string };

export interface PartnerTaxIdentity {
  name: string;
  birthDate: string;
  inn: string;
  ogrnip?: string;
  taxStatus: RegistrationTaxStatus;
}

export const partnerVatOptions = ["none", "5", "7", "22", "review"] as const;
export type PartnerVat = typeof partnerVatOptions[number];
export const partnerVatLabels: Record<PartnerVat, string> = {
  none: "Без НДС",
  "5": "Включён НДС 5%",
  "7": "Включён НДС 7%",
  "22": "Включён НДС 22%",
  review: "Другой вариант или нужна сверка",
};

export interface PartnerAgreement extends PartnerTaxIdentity {
  vat?: PartnerVat;
  signingPhone: string;
  email: string;
  proof: string;
  offerConsent: boolean;
  signingConsent: boolean;
  dataConsent: boolean;
  payoutDetails?: PartnerPayoutDetails;
  expectedOfferAcceptedAt?: string;
}

export interface PartnerActivation extends PartnerAgreement {
  challengeId: string;
  signingCode: string;
}

export interface PartnerDetailsUpdate extends PartnerActivation {
  expectedOfferAcceptedAt: string;
}

export interface Utm {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
}

export interface PartnerLink extends Utm {
  id: string;
  itemId: string;
  path: string;
}

export interface PartnerGarmentDesign extends GarmentDesign {
  lettering?: Lettering[];
}

export interface PartnerItem extends PartnerGarmentDesign {
  id: string;
  slug: string;
  name: string;
  status: "draft" | "published";
  price: number;
  image: string;
  hasSample?: boolean;
  cardImage?: string;
  links: PartnerLink[];
}

export type PartnerItemInput = PartnerGarmentDesign & {
  id?: string;
  draftRequestId?: string;
  name: string;
  status: PartnerItem["status"];
};

export interface AnalyticsRow extends Utm {
  itemId: string;
  itemName: string;
  linkId: string | null;
  visits: number;
  paidOrders: number;
  commission: number;
}

export interface PartnerDayMetrics {
  date: string;
  visits: number;
  convertedVisits: number;
  paidOrders: number;
  commission: number;
}

export interface AccountNotification {
  id: string;
  title: string;
  detail: string;
  href: string;
  createdAt: string;
  readAt: string | null;
}

export type NotificationAudience = "customer" | "partner";
export interface NotificationUpdate {
  readIds?: string[];
  id?: string;
  read?: boolean;
  delete?: boolean;
  markAllRead?: boolean;
  clearRead?: boolean;
}

export interface PartnerDashboard {
  signedTexts?: Partial<Record<"offer" | "signing" | "data", string>>;
  payouts?: {
    enabled: boolean;
    next: string;
    ready: number;
    awaitingSignature: number;
    processing: number;
    paid: number;
    review: number;
    history: { date: string; amount: number; last4: string; status: "paid" | "review" | "processing" | "awaiting_signature" }[];
  };
  partner: PartnerProfile;
  unreadNotificationCount?: number;
  notifications?: AccountNotification[];
  items: PartnerItem[];
  analytics: AnalyticsRow[];
  paidOrderCounts: { all: number; byItem: Record<string, number> };
  activity: {
    asOf: string;
    recent: { week: AnalyticsRow[]; month: AnalyticsRow[] };
    days: { all: PartnerDayMetrics[]; byItem: Record<string, PartnerDayMetrics[]> };
  };
}

export interface VisitInput extends Partial<Utm> {
  slug: string;
  ref?: string;
  viewId: string;
}

export type PurchaseSelection =
  | { kind: "product"; slug: string; size: Size; sample?: boolean; visitId?: string; constructorDesignId?: string; fit?: PurchaseFit; customization?: ProductCustomization }
  | { kind: "custom"; design: GarmentDesign };

export interface CartItem extends CartDisplay {
  id: string;
  selection: PurchaseSelection;
  quantity: number;
}

export interface CartDisplay {
  name: string;
  image: string;
  price: number;
  color: GarmentColor;
  inscription: string;
}

export interface OrderInput {
  requestId: string;
  items: { selection: PurchaseSelection; quantity: number }[];
  checkout?: CheckoutInput;
}

export interface Order {
  sampleItemId?: string;
  id: string;
  status: "pending" | "paid";
  total: number;
  items: CartItem[];
  checkout?: CheckoutDetails;
}

export type FulfillmentStage =
  | "awaiting_payment"
  | "confirmed"
  | "in_production"
  | "shipped"
  | "delivered"
  | "cancelled";

export type OrderEvent = {
  id: number;
  at: string;
  kind: "stage" | "plan" | "delay" | "overdue" | "packed" | "carrier";
  stage: FulfillmentStage;
  planned?: string;
  previous?: string;
  tracking?: string;
  carrier?: string;
};

export interface OrderFulfillment {
  events?: OrderEvent[];
  carrierStatus?: string;
  refunded?: number;
  refundPending?: number;
  paymentHeld?: boolean;
  paymentReview?: boolean;
  reservationExpired?: boolean;
  stage: FulfillmentStage;
  updatedAt?: string;
  plannedShipAt?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  deliveredAt?: string;
}

export interface CustomerOrder extends Order {
  createdAt: string;
  paidAt?: string;
  fulfillment: OrderFulfillment;
}

export interface CustomerConfiguration extends CartDisplay {
  id: string;
  createdAt: string;
  selection: PurchaseSelection;
}

export const routes = {
  home: "/",
  accountEmail: "/?account=email",
  customer: "/account",
  customerOrders: "/account/orders",
  customerWardrobe: "/account/wardrobe",
  customerOrder: (id: string) => `/account/orders/${encodeURIComponent(id)}`,
  customerProfile: (section: "addresses" | "payments" | "notifications" | "support" | "legal" | "about") => `/account/${section}`,
  customerOrderHelp: (id: string) => `/account/support?order=${encodeURIComponent(id)}`,
  customerConfiguration: (slug: string, id: string) => `/product/${encodeURIComponent(slug)}?saved=${encodeURIComponent(id)}`,
  catalog: "/",
  about: "/?about=1",
  register: "/partner/register",
  partnerRegistrationSupport: "mailto:tverfactoryhelp@gmail.com?subject=" + encodeURIComponent("Регистрация партнёра — Ателье Коллаба"),
  partnerGuestRegistration: "/partner/register?from=cabinet",
  partnerAnalyticsRegistration: "/partner/register?from=analytics",
  partnerFinanceRegistration: "/partner/register?from=finance",
  partnerDraftRegistration: "/partner/register?from=constructor",
  partner: "/partner",
  partnerItem: (id: string) => `/partner/items/${encodeURIComponent(id)}`,
  partnerLogin: "/partner?login=1",
  partnerDraftLogin: "/partner?login=1&save=draft",
  partnerSaveDraft: "/partner?save=draft",
  partnerAnalytics: "/partner/analytics",
  partnerFinance: "/partner/finance",
  partnerProfile: "/partner/profile",
  partnerNotifications: "/partner/notifications",
  partnerDocuments: "/partner/documents",
  partnerItemAnalytics: (id: string) => `/partner/analytics/${encodeURIComponent(id)}`,
  chooseModel: "/constructor",
  partnerChooseModel: "/constructor?mode=partner",
  newItem: (productId: number, partner: boolean) =>
    `/constructor?${partner ? "mode=partner&" : ""}productId=${productId}`,
  resumePartnerDraft: "/constructor?mode=partner&resume=1",
  editItem: (id: string) => `/constructor?mode=partner&item=${encodeURIComponent(id)}`,
  product: (slug: string) => `/product/${encodeURIComponent(slug)}`,
  cart: "/cart",
  checkout: "/checkout",
  order: (id: string) => `/checkout/${encodeURIComponent(id)}`,
} as const;
