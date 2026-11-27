import type { Metadata } from "next";
import { OrderPayment } from "@/components/commerce/order-payment";

export const metadata: Metadata = { title: "Тестовая оплата" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderPayment key={id} id={id} />;
}
