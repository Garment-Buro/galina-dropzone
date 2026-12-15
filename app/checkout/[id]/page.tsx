import { reservationMinutes } from "@/lib/server/batches";
import type { Metadata } from "next";
import { OrderPayment } from "@/components/commerce/order-payment";

export const metadata: Metadata = { title: "Оплата заказа" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderPayment key={id} id={id} reservationMinutes={reservationMinutes} />;
}
