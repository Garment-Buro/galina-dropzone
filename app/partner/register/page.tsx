import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PartnerRegistration } from "@/components/partner/registration";
import { routes } from "@/lib/contracts";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { getPartner, partnerSessionCookie } from "@/lib/server/partners";

export const metadata: Metadata = { title: "Данные партнёра" };

const returnPaths = {
  cabinet: routes.partner,
  analytics: routes.partnerAnalytics,
  finance: routes.partnerFinance,
  profile: routes.partnerProfile,
};

export default async function PartnerRegisterPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { from } = await searchParams;
  const origin = from === "cabinet" || from === "analytics" || from === "finance" || from === "profile" ? from : undefined;
  const session = getPartner((await cookies()).get(partnerSessionCookie)?.value);

  if (from === "constructor") redirect(session ? routes.partnerSaveDraft : partnerEmailHref("draft"));
  if (!session) redirect(partnerEmailHref(origin === "profile" ? "profile" : origin ? undefined : "register"));
  if (session.profileComplete) redirect(routes.partnerProfile);
  if (!session.verifiedEmail || !session.email) redirect(partnerEmailHref("register"));

  return <PartnerRegistration backHref={origin ? returnPaths[origin] : routes.partnerProfile} email={session.email} />;
}
