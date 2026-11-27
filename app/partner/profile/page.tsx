import type { Metadata } from "next";
import { PartnerDashboardView } from "@/components/partner/dashboard";

export const metadata: Metadata = { title: "Профиль партнёра" };

export default function PartnerProfilePage() {
  return <PartnerDashboardView view={{ kind: "profile" }} />;
}
