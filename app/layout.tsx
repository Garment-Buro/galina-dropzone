import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import { K52Entry } from "@/components/gb-constructor/K52Entry";
import { k52PreviewPort } from "@/lib/server/k52-preview";

export const metadata: Metadata = {
  title: { default: "Ателье Коллаба", template: "%s — Ателье Коллаба" },
  description: "Ателье Garment Buro. Создавайте одежду, делитесь ссылками и оформляйте тестовые заказы.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children, cart }: { children: ReactNode; cart: ReactNode }) {
  return (
    <html lang="ru">
      <body>
        <K52Entry enabled={Boolean(k52PreviewPort())}>
          {children}
          {cart}
        </K52Entry>
        <div aria-hidden="true" data-slot="page-bottom-surface" />
      </body>
    </html>
  );
}
