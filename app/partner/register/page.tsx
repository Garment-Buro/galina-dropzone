import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { PartnerRegistration, RegistrationPreview } from "@/components/partner/registration";
import { routes } from "@/lib/contracts";
import { getPayoutRegistrationIdentity } from "@/lib/partner-account";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { getPartner, partnerSessionCookie, partnerTaxDetails } from "@/lib/server/partners";

export const metadata: Metadata = { title: "Данные партнёра" };

const returnPaths = {
  cabinet: routes.partner,
  analytics: routes.partnerAnalytics,
  finance: routes.partnerFinance,
  profile: routes.partnerProfile,
};

export default async function PartnerRegisterPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[]; edit?: string | string[]; payout?: string | string[] }>;
}) {
  const { from, edit, payout } = await searchParams;
  const origin = from === "cabinet" || from === "analytics" || from === "finance" || from === "profile" ? from : undefined;
  const backHref = origin ? returnPaths[origin] : routes.partnerProfile;
  const cabinetOrigin = origin === "profile" || origin === "finance";
  const payoutRequested = cabinetOrigin && payout === "1" && edit !== "1";
  const editing = cabinetOrigin && (edit === "1" || payoutRequested);
  if (process.env.NODE_ENV === "development" && process.env.TEST === "true"
    && from !== "constructor" && from !== "customer") {
    const host = (await headers()).get("host") ?? "";
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) {
      return <RegistrationPreview />;
    }
  }

  const session = getPartner((await cookies()).get(partnerSessionCookie)?.value);

  if (from === "constructor") redirect(session ? routes.partnerSaveDraft : partnerEmailHref("draft"));
  if (from === "customer") redirect(session ? routes.partner : partnerEmailHref());
  if (!session) redirect(partnerEmailHref(origin === "profile" ? "profile" : origin ? undefined : "register"));
  if (session.profileComplete && !editing) redirect(routes.partnerProfile);
  if (!session.verifiedEmail || !session.email) redirect(partnerEmailHref("register"));
  if (payoutRequested && session.payoutLast4) redirect(backHref);

  const setupPayout = payoutRequested ? getPayoutRegistrationIdentity(session) : undefined;
  const editProfile = !setupPayout && editing && session.profileComplete && session.offerAcceptedAt ? {
    name: session.name, birthDate: session.birthDate, taxStatus: session.taxStatus,
    ...partnerTaxDetails(session.identityId), offerAcceptedAt: session.offerAcceptedAt,
    payoutLast4: session.payoutLast4,
  } : undefined;

  return <PartnerRegistration backHref={backHref}
    email={session.email} editProfile={editProfile} setupPayout={setupPayout} />;
}
