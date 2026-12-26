import { routes } from "@/lib/contracts";
import { readCabinetPeriod, type CabinetPeriod } from "./cabinet-metrics";

export const cabinetPageTitles = {
  products: "Изделия",
  analytics: "Аналитика",
  itemAnalytics: "Аналитика вещи",
  finance: "Финансы",
  profile: "Профиль",
  notifications: "Уведомления",
  documents: "Документы и политики",
} as const;

type PartnerView =
  | { kind: "products" }
  | { kind: "analytics"; itemId?: string; period?: CabinetPeriod }
  | { kind: "finance" }
  | { kind: "profile" }
  | { kind: "notifications" }
  | { kind: "documents"; documentId?: string };

function singleValue(query: Pick<URLSearchParams, "getAll"> | undefined, key: string) {
  const values = query?.getAll(key);
  return values?.length === 1 ? values[0] : undefined;
}

function decodeItemId(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function readCabinetView(pathname: string, query?: Pick<URLSearchParams, "getAll">): PartnerView {
  const analyticsItemPrefix = routes.partnerAnalytics + "/";
  if (pathname === routes.partnerAnalytics || pathname.startsWith(analyticsItemPrefix)) {
    return {
      kind: "analytics",
      period: readCabinetPeriod(singleValue(query, "period")),
      itemId: pathname.startsWith(analyticsItemPrefix) ? decodeItemId(pathname.slice(analyticsItemPrefix.length)) : undefined,
    };
  }
  if (pathname === routes.partnerFinance) return { kind: "finance" };
  if (pathname === routes.partnerProfile) return { kind: "profile" };
  if (pathname === routes.partnerNotifications) return { kind: "notifications" };
  if (pathname === routes.partnerDocuments) return { kind: "documents", documentId: singleValue(query, "document") };
  return { kind: "products" };
}
