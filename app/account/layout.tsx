import { Suspense, type ReactNode } from "react";
import { CustomerCabinet, CustomerCabinetLoading } from "@/components/customer/cabinet";

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={<CustomerCabinetLoading />}><CustomerCabinet /></Suspense>
      {children}
    </>
  );
}
