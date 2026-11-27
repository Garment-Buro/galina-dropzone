import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Ателье Коллаба — Galina DropZone", template: "%s — Ателье Коллаба" },
  description: "Ателье Garment Buro. Создавайте одежду, делитесь ссылками и оформляйте тестовые заказы.",
};

export default function RootLayout({ children, cart }: { children: ReactNode; cart: ReactNode }) {
  return <html lang="ru"><body>{children}{cart}</body></html>;
}
