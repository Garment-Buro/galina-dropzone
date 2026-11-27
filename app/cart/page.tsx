import type { Metadata } from "next";
import { CartCheckout } from "@/components/commerce/cart-and-checkout";

export const metadata: Metadata = { title: "Корзина" };

export default function Page() {
  return <CartCheckout />;
}
