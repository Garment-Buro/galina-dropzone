"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiRequestError } from "@/lib/api";
import type { CustomerConfiguration, Product, PurchaseSelection } from "@/lib/contracts";
import { defaultLettering, orderedLettering } from "@/lib/lettering-options";
import { onExternalStorefrontSessionChange } from "@/lib/storefront-profile-cache";

type Selection = Extract<PurchaseSelection, { kind: "product" }>;
type SaveFeedback = { key: string; phase: "added" | "wardrobe" | "returned" };
const filledDuration = 350;
const shortcutDuration = 2200;

// Compare the actual design, not visit metadata or JSON property order.
function fingerprint({ slug, size, fit, customization, constructorDesignId }: Selection) {
  return JSON.stringify([slug, size, constructorDesignId, fit && [fit.lengthCm, fit.widthCm, fit.sleeveMode],
    customization?.color, orderedLettering(customization?.lettering ?? []),
    Object.entries(customization?.fields ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    Object.entries(customization?.fieldStyles ?? {}).sort(([a], [b]) => a.localeCompare(b))
      .map(([id, style]) => [id, style.fontId, style.color])]);
}

export function useProductWardrobe(product: Product, selection: Selection, savedId: string | undefined,
  restore: (configuration: CustomerConfiguration) => void, setError: (message: string) => void) {
  const [restoring, setRestoring] = useState(Boolean(savedId));
  const [restoreError, setRestoreError] = useState("");
  const [restoreNeedsLogin, setRestoreNeedsLogin] = useState(false);
  const [retry, setRetry] = useState(0);
  const [entries, setEntries] = useState<{ id: string; key: string }[]>([]);
  const [flash, setFlash] = useState<SaveFeedback>();
  const [busy, setBusy] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const editingId = useRef(savedId);
  const guest = useRef(false);
  const generation = useRef(0);
  const pending = useRef(false);

  const key = fingerprint(selection);
  const currentKey = useRef(key);
  const matching = entries.find(entry => entry.key === key);
  const phase = matching && flash?.key === key ? flash.phase : undefined;
  const shortcut = phase === "wardrobe";
  const nextIconIn = phase === "added" ? filledDuration : phase === "wardrobe" ? shortcutDuration : undefined;

  useLayoutEffect(() => {
    currentKey.current = key;
    setFlash(current => current?.key === key ? current : undefined);
  }, [key]);

  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    if (!nextIconIn) return;
    const timer = window.setTimeout(() => setFlash(current => current?.key === key
      ? { key, phase: phase === "added" ? "wardrobe" : "returned" } : current), nextIconIn);
    return () => window.clearTimeout(timer);
  }, [key, nextIconIn, phase]);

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
            ? [{ id, key: fingerprint(selection) }] : []));
        return;
      }
      const { configuration } = await api.customerConfiguration(id, signal);
      if (signal.aborted) return;
      const saved = configuration.selection;
      const stale = saved.kind === "product"
        ? saved.slug !== product.slug || saved.constructorDesignId !== product.constructorDesignId || !product.sizes.includes(saved.size)
        : saved.design.modelId !== product.modelId || Boolean(product.constructorDesignId);
      if (stale || configuration.price !== product.price) {
        setRestoreError("Вещь или её цена изменились. Открой актуальную версию.");
        return;
      }
      setRestoreError("");
      setRestoreNeedsLogin(false);
      restore(configuration);
      // Older configurations stored one inscription under a different key.
      const normalized: Selection = saved.kind === "product" ? saved : {
        kind: "product", slug: product.slug, size: saved.design.size,
        customization: saved.design.inscription || saved.design.color !== product.color ? {
          color: saved.design.color,
          lettering: saved.design.inscription ? [defaultLettering(product.modelId, saved.design.inscription, saved.design.color)] : [],
        } : undefined,
      };
      setEntries([{ id, key: fingerprint(normalized) }]);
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
      setEntries([]);
      guest.current = false;
      if (editingId.current) setRestoring(true);
      setRetry(count => count + 1);
    });
    return () => { controller.abort(); unsubscribe(); };
  }, [product, restore, retry]);

  function askGuestToSignIn() {
    if (guest.current) setLoginOpen(true);
    return guest.current;
  }

  async function toggle(authenticated = false) {
    if (pending.current || restoring || restoreError) return;
    if (!authenticated && askGuestToSignIn()) return;
    operation.current?.abort();
    const session = generation.current;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (matching) {
        await api.deleteCustomerConfiguration(matching.id);
        if (generation.current !== session) return;
        setFlash(undefined);
        setEntries(current => current.filter(entry => entry.id !== matching.id));
        if (editingId.current === matching.id) {
          editingId.current = undefined;
          // Keep the current artwork editable without a stale link on reload.
          const url = new URL(location.href);
          url.searchParams.delete("saved");
          window.history.replaceState(null, "", url);
        }
      } else {
        const { configuration } = await api.saveCustomerConfiguration(selection, editingId.current);
        if (generation.current !== session) return;
        setEntries(current => [{ id: configuration.id, key }, ...current.filter(entry => entry.id !== configuration.id)]);
        if (currentKey.current === key) setFlash({ key, phase: "added" });
      }
    } catch (reason) {
      if (generation.current !== session) return;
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
    busy, shortcut, nextIconIn, animateReturn: phase === "returned", saved: Boolean(matching), toggle, askGuestToSignIn,
    label: shortcut ? "Открыть мой шкаф" : matching ? "Убрать из моего шкафа" : "Сохранить в мой шкаф",
  };
}
