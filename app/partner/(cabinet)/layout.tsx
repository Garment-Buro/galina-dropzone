import { Suspense, type ReactNode } from "react";
import { PartnerCabinetLoading, PartnerDashboardView } from "@/components/partner/dashboard";

export default function PartnerCabinetLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={<PartnerCabinetLoading />}>
        <PartnerDashboardView />
      </Suspense>
      {children}
    </>
  );
}
