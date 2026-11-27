import type { Metadata } from "next";
import { CartCheckout } from "@/components/commerce/cart-and-checkout";

export const metadata: Metadata = { title: "Оформление заказа" };

export default function Page() {
  return <CartCheckout />;
}
