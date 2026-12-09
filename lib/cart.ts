"use client";

import { orderQuantityLimit, type CartDisplay, type CartItem, type PurchaseSelection } from "@/lib/contracts";

const storageKey = "galina-dropzone-cart";
export const cartChanged = "galina-cart-changed";
export const cartRemovalDelay = 5_000;

type CartPresentation = CartDisplay & { originalColor?: CartDisplay["color"] };
export type CartEntry = CartItem & { originalColor?: CartDisplay["color"]; removeAt?: number };

let removalTimer: number | undefined;

function scheduleCartRemoval(items: CartEntry[]) {
  window.clearTimeout(removalTimer);
  const deadline = items.reduce((earliest, item) => Math.min(earliest, item.removeAt ?? Infinity), Infinity);
  if (Number.isFinite(deadline)) {
    removalTimer = window.setTimeout(getCart, Math.max(0, deadline - Date.now()));
  }
}

export function getCart(): CartEntry[] {
  let items: CartEntry[];
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    items = Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }

  const now = Date.now();
  const current = items.filter((item) => !item.removeAt || item.removeAt > now);
  if (current.length !== items.length) {
    try {
      saveCart(current);
    } catch {
      scheduleCartRemoval(current);
    }
  } else {
    scheduleCartRemoval(current);
  }
  return current;
}

export function saveCart(items: CartEntry[]) {
  localStorage.setItem(storageKey, JSON.stringify(items));
  scheduleCartRemoval(items);
  window.dispatchEvent(new Event(cartChanged));
}

export function addToCart(selection: PurchaseSelection, display: CartPresentation, quantity = 1) {
  const items = getCart();
  const existing = items.find((item) => JSON.stringify(item.selection) === JSON.stringify(selection));
  if (existing) {
    existing.originalColor ??= display.originalColor;
    existing.quantity = Math.min((existing.removeAt ? 0 : existing.quantity) + quantity, orderQuantityLimit);
    delete existing.removeAt;
  } else {
    items.push({ id: crypto.randomUUID(), selection, ...display, quantity: Math.min(quantity, orderQuantityLimit) });
  }
  saveCart(items);
}
