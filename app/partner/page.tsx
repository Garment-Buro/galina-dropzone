import type { Metadata } from "next";
import { PartnerDashboardView } from "@/components/partner/dashboard";

export const metadata: Metadata = { title: "Кабинет партнёра" };

export default function PartnerPage() {
  return <PartnerDashboardView />;
}
