"use client";

import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { PartnerDashboardView } from "@/components/partner/dashboard";

export default function PartnerAnalyticsLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>();

  return (
    <>
      <PartnerDashboardView view={{ kind: "itemAnalytics", itemId: id }} />
      {children}
    </>
  );
}
