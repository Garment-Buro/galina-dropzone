import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerConstructorPage } from "@/components/gb-constructor/PartnerConstructorPage";
import { constructorCatalog } from "@/lib/gb-constructor/catalog";
import { routes } from "@/lib/contracts";

export const metadata: Metadata = { title: "Конструктор" };

export default async function ConstructorPage({
  searchParams,
}: {
  searchParams: Promise<{ productId?: string | string[]; mode?: string | string[]; item?: string | string[]; focus?: string | string[]; resume?: string | string[] }>;
}) {
  const { mode, item, focus, resume, productId } = await searchParams;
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
    />
  );
}
