import type { Metadata } from "next";
import { CartCheckout } from "@/components/commerce/cart-and-checkout";
import { StorefrontHome } from "@/components/storefront/home";

export const metadata: Metadata = { title: "Корзина" };

export default function Page() {
  return (
    <>
      <StorefrontHome />
      <CartCheckout overlay="catalog" />
    </>
  );
}
