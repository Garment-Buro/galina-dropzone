import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerConstructorPage } from "@/components/gb-constructor/PartnerConstructorPage";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import { routes } from "@/lib/contracts";

export const metadata: Metadata = { title: "Конструктор" };

export default async function ConstructorPage({
  searchParams,
}: {
  searchParams: Promise<{ productId?: string | string[]; mode?: string | string[]; item?: string | string[]; focus?: string | string[]; resume?: string | string[] }>;
}) {
  const { mode, item, focus, resume, productId } = await searchParams;
  if (mode !== "partner") redirect(focus === "inscription" ? routes.inscription : routes.constructor);
  const itemId = typeof item === "string" ? item : undefined;

  return (
    <PartnerConstructorPage
      key={itemId ?? "new"}
      productId={typeof productId === "string" ? constructorProduct(Number(productId))?.id : undefined}
      itemId={itemId}
      focusInscription={focus === "inscription"}
      resumeDraft={resume === "1"}
    />
  );
}
