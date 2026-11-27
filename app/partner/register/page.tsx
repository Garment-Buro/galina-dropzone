import type { Metadata } from "next";
import { PartnerRegistration } from "@/components/partner/registration";

export const metadata: Metadata = { title: "Стать партнёром" };

export default function PartnerRegisterPage() {
  return <PartnerRegistration />;
}
