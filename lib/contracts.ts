import type { CheckoutDetails, CheckoutInput } from "@/lib/checkout";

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

export interface ProductCustomization {
  color: GarmentColor;
  lettering: Lettering[];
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

export interface Product {
  slug: string;
  source: "catalog" | "partner";
  name: string;
  description: string;
  image: string;
  price: number;
  modelId: string;
  sizes: readonly Size[];
  defaultSize?: Size;
  color: GarmentColor;
  inscription: string;
}

export const legacyIdentities = [
  { id: "adult", name: "Алекс Смирнов", age: 21 },
  { id: "minor", name: "Алекс Смирнов", age: 16 },
] as const;
export type LegacyIdentityId = (typeof legacyIdentities)[number]["id"];
export type VerificationMethod = "bank" | "gosuslugi" | "support";
export const taxStatuses = { person: "Физлицо", self: "Самозанятый", ip: "ИП" } as const;
export type TaxStatus = keyof typeof taxStatuses;
export interface PartnerProfile {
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
}

export interface PartnerCredentials {
  email: string;
  password: string;
}

export interface PartnerDetails extends PartnerCredentials {
  name: string;
  birthDate: string;
}

export interface PartnerPayoutDetails {
  bankBik: string;
  accountNumber: string;
}

export interface PartnerActivation extends Omit<PartnerDetails, "password"> {
  password?: string;
  verificationMethod: VerificationMethod;
  taxStatus: TaxStatus;
  offerConsent: boolean;
  dataConsent: boolean;
  parentConsent: boolean;
  selfEmployedVerified: boolean;
  payoutDetails?: PartnerPayoutDetails;
}

export interface PartnerDetailsUpdate extends Omit<PartnerActivation, "password"> {
  expectedOfferAcceptedAt: string;
  signingCode: string;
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

export interface PartnerItem extends GarmentDesign {
  id: string;
  slug: string;
  name: string;
  status: "draft" | "published";
  price: number;
  image: string;
  links: PartnerLink[];
}

export type PartnerItemInput = GarmentDesign & {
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

export interface PartnerDashboard {
  partner: PartnerProfile;
  unreadNotificationCount?: number;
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
  | { kind: "product"; slug: string; size: Size; visitId?: string; customization?: ProductCustomization }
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
  id: string;
  status: "pending" | "paid";
  total: number;
  items: CartItem[];
  checkout?: CheckoutDetails;
}

export const routes = {
  home: "/",
  accountEmail: "/?account=email",
  catalog: "/",
  about: "/?about=1",
  register: "/partner/register",
  partnerGuestRegistration: "/partner/register?from=cabinet",
  partnerAnalyticsRegistration: "/partner/register?from=analytics",
  partnerFinanceRegistration: "/partner/register?from=finance",
  partnerDraftRegistration: "/partner/register?from=constructor",
  partner: "/partner",
  partnerIntro: "/partner?intro=1",
  partnerLogin: "/partner?login=1",
  partnerDraftLogin: "/partner?login=1&save=draft",
  partnerSaveDraft: "/partner?save=draft",
  partnerAnalytics: "/partner/analytics",
  partnerFinance: "/partner/finance",
  partnerProfile: "/partner/profile",
  partnerDocuments: "/partner/documents",
  partnerItemAnalytics: (id: string) => `/partner/analytics/${encodeURIComponent(id)}`,
  constructor: "/product/atelier-collaba",
  inscription: "/product/atelier-collaba?focus=inscription",
  partnerConstructor: "/constructor?mode=partner",
  resumePartnerDraft: "/constructor?mode=partner&resume=1",
  editItem: (id: string) => `/constructor?mode=partner&item=${encodeURIComponent(id)}`,
  product: (slug: string) => `/product/${encodeURIComponent(slug)}`,
  cart: "/cart",
  checkout: "/checkout",
  order: (id: string) => `/checkout/${encodeURIComponent(id)}`,
} as const;

export const demoCommissionRate = 0.1;

