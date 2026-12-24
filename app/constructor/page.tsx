import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerConstructorPage } from "@/components/gb-constructor/PartnerConstructorPage";
import { constructorCatalog } from "@/lib/gb-constructor/catalog";
import { routes } from "@/lib/contracts";
import { k52PreviewPort, k52TestOrdersAvailable } from "@/lib/server/k52-preview";
import { qaCutEnabled,qaPngEnabled } from "@/lib/server/production/qa-cut";

export const metadata: Metadata = { title: "Конструктор" };

export default async function ConstructorPage({
  searchParams,
}: {
  searchParams: Promise<{ productId?: string | string[]; mode?: string | string[]; item?: string | string[]; focus?: string | string[]; resume?: string | string[]; preview?: string | string[]; chooseBlank?: string | string[] }>;
}) {
  const { mode, item, focus, resume, productId, preview, chooseBlank } = await searchParams;
  const partner = mode === "partner";
  const itemId = partner && typeof item === "string" ? item : undefined;
  const resumeDraft = partner && resume === "1";
  const selected = typeof productId === "string" ? constructorCatalog.find(model => model.id === Number(productId)) : undefined;
  if (!itemId && !resumeDraft && !selected) {
    const picker = partner ? routes.partnerChooseModel : routes.chooseModel;
    redirect(focus === "inscription" ? picker + "&focus=inscription" : picker);
  }

  return (
    <PartnerConstructorPage
      key={itemId || (resumeDraft ? "resume" : `${partner}-${selected?.id}`)}
      toHome={!partner}
      productId={selected?.id}
      itemId={itemId}
      focusInscription={focus === "inscription"}
      resumeDraft={resumeDraft}
      k52ChooseBase={Boolean(k52PreviewPort() && chooseBlank==="1" && !itemId && !resumeDraft && selected?.id===6)}
      k52OrderEnabled={k52TestOrdersAvailable()}
      k52QaPrintEnabled={qaCutEnabled()}
      k52QaPngEnabled={partner && qaPngEnabled()}
      k52Preview={k52PreviewPort() && (!selected || selected.id===6) ? (preview === "k52-qa" ? "technical" : preview === "classic" || ((itemId || resumeDraft) && preview !== "k52") ? "available" : "open") : undefined}
    />
  );
}
