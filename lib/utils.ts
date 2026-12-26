import type { PurchaseFit } from "@/lib/contracts";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const rubles = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 0,
});

export function formatMoney(amount: number) {
  return rubles.format(amount);
}


export function formatPurchaseFit(fit: PurchaseFit, modelId?: string) {
  const length = fit.garmentLengthCm == null ? "" : `Длина ${fit.garmentLengthCm} см · `;
  if (modelId === "rhinestone-denim") return `${length}Рост ${fit.lengthCm} см · ширина ${fit.widthCm} см`;
  const sleeves = fit.sleeveMode === "height" ? "рукава под рост" : "стандартные рукава";
  return `${length}Рост ${fit.lengthCm} см · ширина ${fit.widthCm} см · ${sleeves}`;
}
