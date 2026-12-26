"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiRequestError } from "@/lib/api";
import type { CustomerConfiguration, FieldStyles, Product, PurchaseSelection } from "@/lib/contracts";
import { orderedLettering } from "@/lib/lettering-options";
import { onExternalStorefrontSessionChange } from "@/lib/storefront-profile-cache";

type Selection = Extract<PurchaseSelection, { kind: "product" }>;

// Returning to the author's ink and font must restore the existing bookmark.
// Keep the same field order even if the customer edits the back first.
export function changedFieldStyles(product: Product, styles?: FieldStyles): FieldStyles {
  const changes: FieldStyles = Object.create(null);
  for (const field of product.textFields ?? []) {
    if (!styles || !Object.hasOwn(styles, field.id)) continue;
    const { color, fontId } = styles[field.id];
    if (fontId !== field.fontId || color.toLowerCase() !== field.color.toLowerCase()) {
      changes[field.id] = { fontId, color: color.toLowerCase() };
    }
  }
  return changes;
}

// Compare the actual design, not visit metadata or JSON property order.
function fingerprint(product: Product, { slug, size, fit, customization, constructorDesignId }: Selection) {
  return JSON.stringify([slug, size, constructorDesignId, fit && [fit.garmentLengthCm, fit.lengthCm, fit.widthCm, fit.sleeveMode],
    customization?.color, orderedLettering(customization?.lettering ?? []),
    Object.entries(customization?.fields ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    changedFieldStyles(product, customization?.fieldStyles)]);
}

export function useProductWardrobe(product: Product, selection: Selection | undefined, savedId: string | undefined,
  restore: (configuration: CustomerConfiguration) => void, setError: (message: string) => void) {
  const [restoring, setRestoring] = useState(Boolean(savedId));
  const [restoreError, setRestoreError] = useState("");
  const [restoreNeedsLogin, setRestoreNeedsLogin] = useState(false);
  const [retry, setRetry] = useState(0);
  const [entries, setEntries] = useState<{ id: string; key: string }[]>([]);
  const [flash, setFlash] = useState<{ key: string; phase: "added" | "wardrobe" | "returned" }>();
  const [busy, setBusy] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const pending = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const editingId = useRef(savedId);
  const restoredId = useRef<string | undefined>(undefined);
  const guest = useRef(false);
  const generation = useRef(0);

  const key = selection ? fingerprint(product, selection) : "";
  const matching = entries.find(entry => entry.key === key);
  const feedback = matching && flash?.key === key ? flash.phase : undefined;
  const shortcut = feedback === "wardrobe";
  const nextIconIn = feedback === "added" ? 350 : shortcut ? 2200 : undefined;
  const currentKey = useRef(key);

  useLayoutEffect(() => {
    currentKey.current = key;
    // A legacy entry may have no fit. Match the actual restored selection,
    // including defaults filled in by the product page.
    if (!restoring && restoredId.current) {
      setEntries([{ id: restoredId.current, key }]);
      restoredId.current = undefined;
    }
  }, [key, restoring]);

  useEffect(() => {
    if (!flash) return;
    if (!feedback) { setFlash(undefined); return; }
    if (!nextIconIn) return;
    const timer = window.setTimeout(() => {
      setFlash({ key, phase: flash.phase === "added" ? "wardrobe" : "returned" });
    }, nextIconIn);
    return () => window.clearTimeout(timer);
  }, [feedback, flash, key, nextIconIn]);

  useEffect(() => {
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;

    async function read() {
      const id = editingId.current;
      if (!id) {
        const { customer } = await api.getCustomer(signal);
        if (signal.aborted) return;
        guest.current = !customer;
        if (!customer) return;
        const { configurations } = await api.customerConfigurations(signal);
        if (!signal.aborted) setEntries(configurations.flatMap(({ id, selection, price }) =>
          selection.kind === "product" && selection.slug === product.slug && price === product.price
            ? [{ id, key: fingerprint(product, selection) }] : []));
        return;
      }
      const { configuration } = await api.customerConfiguration(id, signal);
      if (signal.aborted) return;
      const saved = configuration.selection;
      const stale = saved.kind === "product"
        ? saved.slug !== product.slug || saved.constructorDesignId !== product.constructorDesignId || !product.sizes.includes(saved.size)
        : product.source !== "catalog" || saved.design.modelId !== product.modelId || !product.sizes.includes(saved.design.size);
      if (stale || configuration.price !== product.price) {
        setRestoreError("Вещь или её цена изменились. Открой актуальную версию.");
        return;
      }
      setRestoreError("");
      setRestoreNeedsLogin(false);
      restore(configuration);
      restoredId.current = id;
    }

    void read().catch((reason: unknown) => {
      if (signal.aborted || !editingId.current) return;
      const needsLogin = reason instanceof ApiRequestError && reason.status === 401;
      setRestoreNeedsLogin(needsLogin);
      setRestoreError(needsLogin ? "Войди в личный кабинет, чтобы открыть конфигурацию."
        : "Не удалось открыть сохранённую конфигурацию.");
    }).finally(() => {
      if (!signal.aborted) setRestoring(false);
    });

    const unsubscribe = onExternalStorefrontSessionChange(() => {
      controller.abort();
      generation.current++;
      pending.current = false;
      setBusy(false);
      setFlash(undefined);
      restoredId.current = undefined;
      setEntries([]);
      guest.current = false;
      if (editingId.current) setRestoring(true);
      setRetry(count => count + 1);
    });
    return () => { controller.abort(); unsubscribe(); generation.current++; };
  }, [product, restore, retry]);

  function askGuestToSignIn() {
    if (guest.current) setLoginOpen(true);
    return guest.current;
  }

  async function toggle(authenticated = false) {
    if (!selection) return;
    if (pending.current || busy || restoring || restoreError) return;
    if (!authenticated && askGuestToSignIn()) return;
    operation.current?.abort();
    const session = generation.current;
    pending.current = true;
    setBusy(true);
    setFlash(undefined);
    setError("");
    try {
      if (matching) {
        await api.deleteCustomerConfiguration(matching.id);
        if (generation.current !== session) return;
        setEntries(current => current.filter(entry => entry.id !== matching.id));
        if (editingId.current === matching.id) {
          editingId.current = undefined;
          // Keep the current artwork editable without a stale link on reload.
          const url = new URL(location.href);
          url.searchParams.delete("saved");
          window.history.replaceState(window.history.state, "", url);
        }
      } else {
        const { configuration } = await api.saveCustomerConfiguration(selection, editingId.current);
        if (generation.current !== session) return;
        setEntries(current => [{ id: configuration.id, key }, ...current.filter(entry => entry.id !== configuration.id)]);
        // The user can change options while the request is in flight.
        // Store the successful result but never animate another version.
        if (currentKey.current === key) setFlash({ key, phase: "added" });
      }
    } catch (reason) {
      if (generation.current !== session || currentKey.current !== key) return;
      if (reason instanceof ApiRequestError && reason.status === 401) {
        guest.current = true;
        setLoginOpen(true);
      } else setError(reason instanceof Error ? reason.message : "Не удалось обновить шкаф.");
    } finally {
      if (generation.current === session) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function onAuthenticated(onIncomplete?: () => void) {
    setLoginOpen(false);
    guest.current = false;
    if (restoreNeedsLogin || matching) {
      setRestoreNeedsLogin(false);
      setRestoreError("");
      setRestoring(Boolean(editingId.current));
      setEntries([]);
      setRetry(count => count + 1);
    } else if (onIncomplete) onIncomplete();
    else await toggle(true);
  }

  return {
    restoring, restoreError, restoreNeedsLogin, loginOpen, setLoginOpen, onAuthenticated,
    busy, shortcut, nextIconIn, animateReturn: feedback === "returned", saved: Boolean(matching), toggle, askGuestToSignIn,
    label: shortcut ? "Открыть мой шкаф" : matching ? "Убрать из моего шкафа" : "Сохранить в мой шкаф",
  };
}
