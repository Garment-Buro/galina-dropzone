"use client";

import { orderQuantityLimit, type CartDisplay, type CartItem, type PurchaseSelection } from "@/lib/contracts";

const storageKey = "galina-dropzone-cart";
export const cartChanged = "galina-cart-changed";
export const cartRemovalDelay = 5_000;

type CartPresentation = CartDisplay & { originalColor?: CartDisplay["color"] };
export type CartEntry = CartItem & { sampleItemId?: string; originalColor?: CartDisplay["color"]; removeAt?: number };

let removalTimer: number | undefined;

function scheduleCartRemoval(items: CartEntry[]) {
  window.clearTimeout(removalTimer);
  const deadline = items.reduce((earliest, item) => Math.min(earliest, item.removeAt ?? Infinity), Infinity);
  if (Number.isFinite(deadline)) {
    removalTimer = window.setTimeout(getCart, Math.max(0, deadline - Date.now()));
  }
}

// The author's one-off sample lives in this tab only, leaving their shopping bag intact.
function currentCart() {
  const sample = location.pathname === "/checkout" && new URLSearchParams(location.search).get("sample");
  return sample ? {storage:sessionStorage,key:storageKey+"-sample-"+sample} : {storage:localStorage,key:storageKey};
}

export function startSample(selection:PurchaseSelection,display:CartPresentation & { sampleItemId: string }) {
  const id = crypto.randomUUID();
  sessionStorage.setItem(storageKey+"-sample-"+id,JSON.stringify([{id,selection,...display,quantity:1}]));
  return "/checkout?sample="+id;
}

export function getCart(): CartEntry[] {
  let items: CartEntry[];
  try {
    const {storage,key} = currentCart();
    const stored: unknown = JSON.parse(storage.getItem(key) ?? "[]");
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
  const {storage,key} = currentCart();
  storage.setItem(key, JSON.stringify(items));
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
