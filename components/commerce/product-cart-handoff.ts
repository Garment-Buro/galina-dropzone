"use client";

export type ProductCartHandoff = {
  height: number;
  finish: () => void;
};

export type ProductCartIntent = ProductCartHandoff & {
  isActive: () => boolean;
};

let pending: ProductCartIntent | undefined;
const entryTimeout = 12_000;

/** Passes a live product-panel gesture to the intercepted cart route. */
export function stageProductCartHandoff(from: ProductCartIntent) {
  if (!from.isActive()) { from.finish(); return; }
  pending?.finish();
  let finished = false;
  let timeout: ReturnType<typeof setTimeout>;
  const entry: ProductCartIntent = {
    height: from.height,
    isActive: from.isActive,
    finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (pending === entry) pending = undefined;
      from.finish();
    },
  };
  pending = entry;
  timeout = setTimeout(entry.finish, entryTimeout);
}

export function takeProductCartHandoff(): ProductCartHandoff | undefined {
  const entry = pending;
  pending = undefined;
  if (!entry?.isActive()) {
    entry?.finish();
    return;
  }
  return entry;
}
