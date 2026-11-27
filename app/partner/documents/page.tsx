import type { Metadata } from "next";
import { PartnerDashboardView } from "@/components/partner/dashboard";

export const metadata: Metadata = { title: "Документы и политики" };

export default async function PartnerDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ document?: string | string[] }>;
}) {
  const { document } = await searchParams;
  return <PartnerDashboardView view={{ kind: "documents", documentId: typeof document === "string" ? document : undefined }} />;
}
