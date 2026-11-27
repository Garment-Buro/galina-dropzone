"use client";

import { orderQuantityLimit, type CartDisplay, type CartItem, type PurchaseSelection } from "@/lib/contracts";

const storageKey = "galina-dropzone-cart";
export const cartChanged = "galina-cart-changed";

export function getCart(): CartItem[] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export function saveCart(items: CartItem[]) {
  localStorage.setItem(storageKey, JSON.stringify(items));
  window.dispatchEvent(new Event(cartChanged));
}

export function addToCart(selection: PurchaseSelection, display: CartDisplay, quantity = 1) {
  const items = getCart();
  const existing = items.find((item) => JSON.stringify(item.selection) === JSON.stringify(selection));
  if (existing) {
    existing.quantity = Math.min(existing.quantity + quantity, orderQuantityLimit);
  } else {
    items.push({ id: crypto.randomUUID(), selection, ...display, quantity: Math.min(quantity, orderQuantityLimit) });
  }
  saveCart(items);
}
