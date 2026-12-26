"use client";

import { useEffect } from "react";

const TELEGRAM_MOBILE = /iPhone|iPad|iPod|Android/i;
const TELEGRAM_BROWSER = /Telegram/i;
const OPEN_DRAWER = '[data-slot="drawer-popup"][data-open]';

function parseRgb(color: string): [number, number, number, number] | null {
  const match = color.match(/^rgba?\((.+)\)$/i);
  if (!match) return null;

  const parts = match[1].replace(/\//g, " ").split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channels = parts.slice(0, 3).map((part) => Number.parseFloat(part));
  const alpha = parts[3] === undefined ? 1 : Number.parseFloat(parts[3]) / (parts[3].endsWith("%") ? 100 : 1);
  if (channels.some((channel) => !Number.isFinite(channel)) || !Number.isFinite(alpha)) return null;
  return [channels[0], channels[1], channels[2], alpha];
}

function opaqueColor(background: string, overlay: string): string {
  const base = parseRgb(background);
  const shade = parseRgb(overlay);
  if (!base || !shade) return background;

  const alpha = Math.min(1, Math.max(0, shade[3]));
  return `#${base.slice(0, 3).map((channel, index) =>
    Math.round(shade[index] * alpha + channel * (1 - alpha)).toString(16).padStart(2, "0"),
  ).join("")}`;
}

export function TelegramMobileBrowserFix() {
  useEffect(() => {
    const userAgent = navigator.userAgent;
    if (!TELEGRAM_MOBILE.test(userAgent) || !TELEGRAM_BROWSER.test(userAgent)) return;

    const root = document.documentElement;
    root.dataset.telegramBrowser = "";

    const existingThemeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const themeColor = existingThemeColor ?? document.createElement("meta");
    if (!existingThemeColor) {
      themeColor.name = "theme-color";
      document.head.append(themeColor);
    }
    const previousThemeColor = existingThemeColor?.content;

    const updateThemeColor = () => {
      if (!themeColor.isConnected) document.head.append(themeColor);

      const surface = getComputedStyle(root).backgroundColor || "#ffffff";
      const popup = document.querySelector<HTMLElement>(OPEN_DRAWER);
      const viewport = popup?.closest<HTMLElement>('[data-slot="drawer-viewport"]');
      const candidate = viewport?.previousElementSibling;
      const backdrop = candidate instanceof HTMLElement && candidate.dataset.slot === "drawer-backdrop"
        ? candidate
        : null;
      const nextColor = popup && backdrop
        ? opaqueColor(surface, getComputedStyle(backdrop).backgroundColor)
        : surface;
      if (themeColor.content !== nextColor) themeColor.content = nextColor;
    };

    let updateFrame = 0;
    const scheduleThemeColor = () => {
      if (updateFrame) return;
      updateFrame = requestAnimationFrame(() => {
        updateFrame = 0;
        updateThemeColor();
      });
    };

    const observer = new MutationObserver(scheduleThemeColor);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-open", "data-ending-style", "data-page-surface"],
      childList: true,
      subtree: true,
    });
    observer.observe(document.head, { childList: true, subtree: true });
    updateThemeColor();

    return () => {
      observer.disconnect();
      if (updateFrame) cancelAnimationFrame(updateFrame);
      delete root.dataset.telegramBrowser;
      if (previousThemeColor === undefined) themeColor.remove();
      else themeColor.content = previousThemeColor;
    };
  }, []);

  return null;
}
