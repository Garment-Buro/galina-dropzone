import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Constructor } from "@/components/commerce/constructor";
import { routes } from "@/lib/contracts";

export const metadata: Metadata = { title: "Конструктор" };

export default async function ConstructorPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string | string[]; item?: string | string[]; focus?: string | string[]; resume?: string | string[] }>;
}) {
  const { mode, item, focus, resume } = await searchParams;
  if (mode !== "partner") redirect(focus === "inscription" ? routes.inscription : routes.constructor);
  const itemId = typeof item === "string" ? item : undefined;

  return (
    <Constructor
      key={itemId ?? "new"}
      itemId={itemId}
      focusInscription={focus === "inscription"}
      resumeDraft={resume === "1"}
    />
  );
}
