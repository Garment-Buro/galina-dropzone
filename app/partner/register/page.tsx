import type { Metadata } from "next";
import { PartnerRegistration } from "@/components/partner/registration";
import { routes } from "@/lib/contracts";

export const metadata: Metadata = { title: "Стать партнёром" };

const returnPaths = {
  cabinet: routes.partner,
  analytics: routes.partnerAnalytics,
  finance: routes.partnerFinance,
  constructor: routes.resumePartnerDraft,
};

export default async function PartnerRegisterPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { from } = await searchParams;
  const origin = from === "cabinet" || from === "analytics" || from === "finance" || from === "constructor" ? from : undefined;
  return <PartnerRegistration backHref={origin ? returnPaths[origin] : routes.home} withDraft={origin === "constructor"} />;
}
