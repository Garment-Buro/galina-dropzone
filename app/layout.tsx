import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import { TelegramMobileBrowserFix } from "@/components/telegram-mobile-browser-fix";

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
        <TelegramMobileBrowserFix />
        {children}
        {cart}
        <div aria-hidden="true" data-slot="page-bottom-surface" />
      </body>
    </html>
  );
}
