"use client";

import { Bookmark, CaseSensitive } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import "@fontsource/lobster/400.css";
import "@fontsource/ponomar/400.css";
import "@fontsource/russo-one/400.css";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { Button } from "@/components/ui/button";
import { api, ApiRequestError } from "@/lib/api";
import { addToCart, getCart } from "@/lib/cart";
import { getModel } from "@/lib/catalog";
import {
  garmentColors, letteringLimit, orderQuantityLimit, routes,
  type GarmentColor, type Lettering, type Product, type ProductBatch, type PurchaseFit, type PurchaseSelection, type Size, type VisitInput,
} from "@/lib/contracts";
import { defaultLettering, orderedLettering } from "@/lib/lettering-options";
import { useSessionInscription } from "@/lib/session-inscription";
import { formatMoney } from "@/lib/utils";
import { LetteringEditor, LetteringOnGarment, type DraftLettering } from "./product-lettering";
import styles from "./product-detail.module.css";
import { StorefrontIcon } from "./storefront-icon";

export type LinkTracking = Omit<VisitInput, "slug" | "viewId">;

const atelierSwatches: Partial<Record<GarmentColor, string>> = {
  graphite: "#6c6c6c", sand: "#c1b8ac", black: "#1c1c1c", milk: "#fff",
};
function initialLettering(product: Product, text: string, color = product.color): DraftLettering {
  return { ...defaultLettering(product.modelId, text, color), id: 0 };
}

const ProductFitDialog = dynamic(() => import("./product-fit-dialog").then(module => module.ProductFitDialog), { ssr: false });

function SizePicker({ placement, size, onOpen, disabled }: {
  placement: "toolbar" | "purchase";
  size: Size;
  onOpen: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
}) {
  return (
    <button className={styles.sizePicker} data-placement={placement} type="button" aria-haspopup="dialog"
      disabled={disabled} onClick={event => onOpen(event.currentTarget)}>
      Размер: {size}
      <Image src="/storefront/product/size.svg" alt="" aria-hidden width={16} height={11} />
    </button>
  );
}

function batchLabel(batch: ProductBatch) {
  if (!batch.remaining) return "Партия распродана";
  return batch.total === undefined
    ? `Осталось ${batch.remaining} шт.`
    : `Осталось ${batch.remaining} из ${batch.total} шт.`;
}

export function ProductDetail({ product, batch, tracking, focusInscription, savedId }: {
  product: Product; batch?: ProductBatch; tracking: LinkTracking; focusInscription: boolean; savedId?: string;
}) {
  const router = useRouter();
  const model = getModel(product.modelId);
  const colors = useMemo(() => (
    (model?.colors ?? [product.color]).map(id => garmentColors.find(option => option.id === id)!)
  ), [model, product.color]);
  const isAtelier = product.modelId === "atelier-collaba";
  const shareHomeInscription = isAtelier && product.source === "catalog";
  const [sessionInscription, setSessionInscription] = useSessionInscription();
  const [size, setSize] = useState<Size>(product.defaultSize ?? (product.sizes.includes("M") ? "M" : product.sizes[0]));
  const [color, setColor] = useState(product.color);
  const [requestedQuantity, setQuantity] = useState(1);
  const [fit, setFit] = useState<PurchaseFit>();
  const [fitOpen, setFitOpen] = useState<boolean>();
  const fitTrigger = useRef<HTMLButtonElement>(null);
  const quantityLimit = Math.min(orderQuantityLimit, batch?.remaining ?? orderQuantityLimit);
  const quantity = Math.min(requestedQuantity, Math.max(1, quantityLimit));
  const [option, setOption] = useState<"lettering" | "color">("lettering");
  const [draft, setDraft] = useState<DraftLettering[] | null>(null);
  const [active, setActive] = useState<number | null>(focusInscription ? 0 : null);
  const [zoom, setZoom] = useState(100);
  const [adding, setAdding] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [error, setError] = useState("");
  const [restoring, setRestoring] = useState(Boolean(savedId));
  const [restoreError, setRestoreError] = useState("");
  const [restoreNeedsLogin, setRestoreNeedsLogin] = useState(false);
  const [restoreRetry, setRestoreRetry] = useState(0);
  const [configurationId, setConfigurationId] = useState<string>();
  const [savedNotice, setSavedNotice] = useState(false);
  const [savingConfiguration, setSavingConfiguration] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const nextLayer = useRef(Math.max(1, product.lettering?.length ?? 0));
  const art = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const saveTrigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const purchaseDrag = useRef<{ pointerId: number | null; x: number; y: number; moved: boolean } | null>(null);
  const visit = useRef<{ viewId?: string; request?: Promise<string> }>({});

  const baseline = product.inscription || (shareHomeInscription ? sessionInscription : "");
  const inheritedLayers = product.lettering?.map((layer, id) => ({ ...layer, id }))
    ?? (baseline || focusInscription ? [initialLettering(product, baseline)] : []);
  const layers = draft ?? inheritedLayers;
  const selected = option === "lettering" ? layers.find(({ id }) => id === active) : undefined;
  const editingLocked = restoring || savingConfiguration || Boolean(restoreError);
  const buyDisabled = editingLocked || !quantityLimit || adding || navigating;

  const getVisitId = useCallback(() => {
    const current = visit.current;
    current.viewId ??= crypto.randomUUID();
    current.request ??= api.recordVisit({
      ...tracking, slug: product.slug, viewId: current.viewId,
    }).then(({ visitId }) => visitId).catch((cause: unknown) => {
      current.request = undefined;
      throw cause;
    });
    return current.request;
  }, [product.slug, tracking]);

  useEffect(() => {
    if (product.source === "partner") void getVisitId().catch(() => {});
  }, [getVisitId, product.source]);

  useEffect(() => {
    if (focusInscription) input.current?.focus();
  }, [focusInscription]);

  useEffect(() => {
    if (!savedId) return;
    const operation = new AbortController();
    void api.customerConfiguration(savedId, operation.signal).then(({ configuration }) => {
      if (operation.signal.aborted) return;
      const { selection } = configuration;
      if (selection.kind === "custom") {
        if (selection.design.modelId !== product.modelId) throw new Error("Конфигурация относится к другой вещи.");
        const { size, color, inscription } = selection.design;
        setSize(size);
        setColor(color);
        setDraft(inscription ? [initialLettering(product, inscription, color)] : []);
      } else {
        if (selection.slug !== product.slug) throw new Error("Конфигурация относится к другой вещи.");
        setSize(selection.size);
        setFit(selection.fit);
        setColor(configuration.color);
        const lettering = selection.customization?.lettering ?? product.lettering;
        const draft = lettering?.map((layer, id) => ({ ...layer, id }))
          ?? (product.inscription ? [initialLettering(product, product.inscription, configuration.color)] : []);
        setDraft(draft);
        nextLayer.current = Math.max(1, draft.length);
      }
      setConfigurationId(configuration.id);
    }).catch((reason: unknown) => {
      if (operation.signal.aborted) return;
      const needsLogin = reason instanceof ApiRequestError && reason.status === 401;
      setRestoreNeedsLogin(needsLogin);
      setRestoreError(needsLogin ? "Войди в личный кабинет, чтобы открыть конфигурацию."
        : "Не удалось открыть сохранённую конфигурацию.");
    }).finally(() => {
      if (!operation.signal.aborted) setRestoring(false);
    });
    return () => operation.abort();
  }, [product, restoreRetry, savedId]);

  function saveLayers(next: DraftLettering[]) {
    setDraft(next);
    setSavedNotice(false);
    const firstText = next[0]?.text ?? "";
    if (shareHomeInscription && firstText !== sessionInscription) setSessionInscription(firstText);
  }

  function updateLettering(id: number, changes: Partial<Lettering>) {
    saveLayers(layers.map((layer) => layer.id === id ? { ...layer, ...changes } : layer));
  }

  function selectLayer(id: number) {
    setOption("lettering");
    setActive(id);
  }

  function openEditor() {
    const layer = layers.find(({ id }) => id === active) ?? layers[0];
    flushSync(() => {
      if (layer) {
        selectLayer(layer.id);
      } else {
        const fresh = { ...initialLettering(product, "", color), id: nextLayer.current++ };
        setDraft([fresh]);
        selectLayer(fresh.id);
      }
    });
    input.current?.focus();
  }

  function duplicateLettering(layer: DraftLettering) {
    if (layers.length >= letteringLimit) return;
    const copy = { ...layer, id: nextLayer.current++, y: layer.y <= 76 ? layer.y + 14 : layer.y - 14 };
    saveLayers([...layers, copy]);
    selectLayer(copy.id);
  }

  function removeLettering(id: number) {
    const next = layers.filter((layer) => layer.id !== id);
    saveLayers(next);
    setActive(next[0]?.id ?? null);
    requestAnimationFrame(() => (next.length ? input.current : editTrigger.current)?.focus());
  }

  function currentSelection(): Extract<PurchaseSelection, { kind: "product" }> {
    const lettering = orderedLettering(layers);
    const original = product.inscription ? [defaultLettering(product.modelId, product.inscription, product.color)] : [];
    const customization = product.lettering || color !== product.color || JSON.stringify(lettering) !== JSON.stringify(original)
      ? { color, lettering }
      : undefined;
    return { kind: "product", slug: product.slug, size, customization, fit, constructorDesignId: product.constructorDesignId };
  }

  async function persistConfiguration() {
    const { configuration } = await api.saveCustomerConfiguration(currentSelection(), configurationId);
    setConfigurationId(configuration.id);
    setSavedNotice(true);
  }

  async function saveConfiguration() {
    if (savingConfiguration || restoring || restoreError) return;
    setSavingConfiguration(true);
    setError("");
    try {
      await persistConfiguration();
    } catch (reason) {
      if (reason instanceof ApiRequestError && reason.status === 401) setLoginOpen(true);
      else setError(reason instanceof Error ? reason.message : "Не удалось сохранить конфигурацию.");
    } finally {
      setSavingConfiguration(false);
    }
  }

  function openFit(trigger: HTMLButtonElement) {
    fitTrigger.current = trigger;
    setFitOpen(true);
  }

  function saveFit(size: Size, color: GarmentColor, fit?: PurchaseFit) {
    setSize(size);
    setColor(color);
    setFit(fit);
    setFitOpen(false);
    setSavedNotice(false);
  }

  async function buy() {
    if (saving.current || buyDisabled) return;
    saving.current = true;
    setAdding(true);
    setError("");
    const selection = currentSelection();

    try {
      if (batch) {
        const inCart = getCart().reduce((count, item) => (
          !item.removeAt && item.selection.kind === "product" && item.selection.slug === product.slug
            ? count + item.quantity : count
        ), 0);
        if (inCart + quantity > batch.remaining) {
          throw new Error(`Осталось ${batch.remaining} шт. Учтите количество, которое уже в корзине.`);
        }
      }
      const visitId = product.source === "partner" ? await getVisitId() : undefined;
      addToCart({ ...selection, visitId }, {
        name: product.name, image: product.image, price: product.price, color,
        originalColor: product.color,
        inscription: orderedLettering(layers).map(({ text }) => text).join(" · "),
      }, quantity);
      startNavigation(() => router.push(routes.cart, { scroll: false }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось добавить вещь в корзину.");
    } finally {
      saving.current = false;
      setAdding(false);
    }
  }

  function startPurchaseDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    purchaseDrag.current = null;
    if (buyDisabled) return;
    const control = (event.target as Element).closest("a, button");
    if (control && !control.matches("[data-cart-entry], [data-cart-drag-handle]")) return;
    purchaseDrag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    (control ?? event.currentTarget).setPointerCapture(event.pointerId);
  }

  function trackPurchaseDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = purchaseDrag.current;
    if (drag?.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = drag.y - event.clientY;
    if (Math.hypot(dx, dy) >= 12) drag.moved = true;
    if (event.type === "pointerup") {
      drag.pointerId = null;
      if (dy >= 44 && dy > Math.abs(dx)) void buy();
    }
  }

  return (
    <main className={styles.page} data-page-surface="commerce">
      <div className={styles.pageTexture} aria-hidden="true">
        <div className={styles.pageTextureArt}>
          <Image src="/storefront/product/concrete-background.png" alt="" fill sizes="(max-width: 767px) 132vw, 100vw" />
        </div>
      </div>
      <article className={styles.layout} aria-labelledby="product-title" aria-busy={restoring || undefined}>
        <Link href={savedId ? `${routes.customerWardrobe}?filter=created` : routes.catalog} className={styles.back}
          aria-label={savedId ? "Назад в мой шкаф" : "Назад в каталог"}>
          <StorefrontIcon name="back" />
          <span aria-hidden>{savedId ? "Назад в мой шкаф" : "Назад в каталог"}</span>
        </Link>
        <SizePicker placement="toolbar" size={size} onOpen={openFit} disabled={editingLocked} />

        <div className={styles.preview} inert={editingLocked}>
          <div className={styles.stage}>
            <div className={styles.art} data-atelier={isAtelier} ref={art} style={{ scale: zoom / 100 }}>
              <GarmentPhoto
                detail
                src={product.image} alt={product.name} className={styles.photo}
                color={color} originalColor={model?.defaultColor ?? product.color} fetchPriority="high"
              />
              {layers.filter((layer) => layer.text.trim() || selected?.id === layer.id).map((layer) => (
                <LetteringOnGarment key={layer.id} layer={layer} art={art}
                  active={selected?.id === layer.id}
                  onSelect={() => selectLayer(layer.id)}
                  onChange={(changes) => updateLettering(layer.id, changes)}
                  onDuplicate={() => duplicateLettering(layer)}
                  onRemove={() => removeLettering(layer.id)}
                  canDuplicate={layers.length < letteringLimit}
                />
              ))}
            </div>
          </div>
          <input className={styles.zoom} type="range" min={100} max={160} step={5} value={zoom}
            aria-label="Масштаб предпросмотра" aria-valuetext={`${zoom}%`}
            onChange={(event) => setZoom(Number(event.target.value))}
          />
        </div>

        <div className={styles.sidebar}>
          <section className={styles.options} aria-label="Настройка вещи" inert={editingLocked}>
            <div className={styles.segmented} role="group" aria-label="Параметр настройки">
              <Button variant="secondary" className={styles.segment} aria-pressed={option === "lettering"}
                onClick={() => setOption("lettering")}><CaseSensitive className="size-4" aria-hidden /> Надпись</Button>
              <Button variant="secondary" className={styles.segment} aria-pressed={option === "color"}
                onClick={() => setOption("color")}><StorefrontIcon name="color" className="size-3.5 opacity-100" /> Цвет</Button>
            </div>
            {option === "color" ? (
              <fieldset className={styles.fabricPalette}>
                <legend className="sr-only">Цвет ткани</legend>
                {colors.map(({ id, hex, name }) => (
                  <label key={id} className={styles.swatchOption}>
                    <input type="radio" name="garment-color" className="sr-only" value={id} aria-label={name}
                      checked={color === id} onChange={() => { setColor(id); setSavedNotice(false); }} />
                    <span className={styles.swatch} style={{ backgroundColor: (isAtelier && atelierSwatches[id]) || hex }} />
                  </label>
                ))}
              </fieldset>
            ) : selected ? (
              <LetteringEditor layer={selected} input={input}
                onChange={(changes) => updateLettering(selected.id, changes)}
                onDone={() => {
                  setActive(null);
                  requestAnimationFrame(() => editTrigger.current?.focus());
                }}
              />
            ) : (
              <Button ref={editTrigger} variant="outline" className={styles.addLettering} onClick={openEditor}>
                <StorefrontIcon name="plus" className="size-3.5 opacity-100" /> {layers.some(({ text }) => text.trim()) ? "Изменить надпись" : "Добавить надпись"}
              </Button>
            )}
          </section>

          <SizePicker placement="purchase" size={size} onOpen={openFit} disabled={editingLocked} />
          <div className={styles.purchaseBar}>
            <div className={styles.purchaseCopy}>
              <div className={styles.titleRow}>
                <h1 id="product-title">{product.name}</h1>
                {batch && <span className={styles.batch}>{batchLabel(batch)}</span>}
              </div>
              <p>{product.description}</p>
            </div>
            <div className={styles.purchase} data-editing={Boolean(selected)}
              onPointerDown={startPurchaseDrag} onPointerMove={trackPurchaseDrag} onPointerUp={trackPurchaseDrag}
              onPointerCancel={(event) => {
                if (purchaseDrag.current?.pointerId === event.pointerId) purchaseDrag.current = null;
              }}
              onClickCapture={(event) => {
                // A captured pointer can still produce a click after a drag.
                if (event.detail !== 0 && purchaseDrag.current?.moved) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}>
              <button type="button" className={styles.purchaseHandle} data-cart-drag-handle
                aria-label="Добавить вещь и открыть корзину" aria-haspopup="dialog" disabled={buyDisabled} onClick={buy} />
              <div className={styles.purchaseRow}>
                <strong aria-label="Стоимость">{formatMoney(product.price * quantity)}</strong>
                <div className={styles.quantity} role="group" aria-label="Количество">
                  <Button variant="ghost" size="icon" aria-label="Уменьшить количество" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}><StorefrontIcon name="minus" className="size-3.5 opacity-100" /></Button>
                  <output aria-label="Количество вещей">{quantity}</output>
                  <Button variant="ghost" size="icon" aria-label="Увеличить количество" disabled={quantity >= quantityLimit} onClick={() => setQuantity(quantity + 1)}><StorefrontIcon name="plus" className="size-3.5 opacity-100" /></Button>
                </div>
              </div>
              {error && <p className={styles.error} role="alert">{error}</p>}
              {restoring && <p className={styles.saveNotice} role="status">Загружаем конфигурацию…</p>}
              {restoreError ? (
                <>
                  <p className={styles.error} role="alert">{restoreError} <Link href={routes.product(product.slug)}>Открыть товар</Link></p>
                  {restoreNeedsLogin && <Button ref={saveTrigger} onClick={() => setLoginOpen(true)} aria-haspopup="dialog">Войти по почте</Button>}
                </>
              ) : (
                <div className={styles.purchaseActions}>
                  <Button className={styles.buy} loading={adding || navigating} disabled={buyDisabled} onClick={buy} aria-haspopup="dialog" data-cart-entry>
                    <StorefrontIcon name="bag" className="size-5 opacity-100" /> {quantityLimit ? "Купить" : "Партия распродана"}
                  </Button>
                  <Button ref={saveTrigger} className={styles.saveConfiguration} variant="outline" size="icon-lg" loading={savingConfiguration}
                    disabled={restoring || adding || navigating} type="button" title="Сохранить в мой шкаф" aria-label="Сохранить в мой шкаф"
                    onClick={() => void saveConfiguration()}><Bookmark aria-hidden="true" fill={savedNotice ? "currentColor" : "none"} /></Button>
                </div>
              )}
              {savedNotice && <p className={styles.saveNotice} role="status">Сохранено в шкафу. <Link href={`${routes.customerWardrobe}?filter=created`}>Открыть</Link></p>}
            </div>
          </div>
        </div>
      </article>
      <div aria-hidden="true" data-slot="product-bottom-surface" />
      {fitOpen !== undefined && (
        <ProductFitDialog open={fitOpen} onClose={() => setFitOpen(false)} onSave={saveFit} trigger={fitTrigger}
          product={product} colors={colors} size={size} color={color} fit={fit}
          originalColor={model?.defaultColor ?? product.color} remaining={batch?.remaining ?? orderQuantityLimit} />
      )}
      <CustomerSignIn open={loginOpen} onOpenChange={setLoginOpen} trigger={saveTrigger} onAuthenticated={async () => {
        setLoginOpen(false);
        if (restoreNeedsLogin) {
          setRestoreNeedsLogin(false);
          setRestoreError("");
          setRestoring(true);
          setRestoreRetry((count) => count + 1);
          return;
        }
        setSavingConfiguration(true);
        try {
          await persistConfiguration();
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "Не удалось сохранить конфигурацию.");
        } finally {
          setSavingConfiguration(false);
        }
      }} />
    </main>
  );
}
