"use client";

import { Bookmark, CaseSensitive, Rotate3D, Shirt, ZoomIn, ZoomOut } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import "@fontsource/lobster/400.css";
import "@fontsource/ponomar/400.css";
import "@fontsource/russo-one/400.css";
import { PersonalizedPreview } from "@/components/commerce/personalized-preview";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { addToCart, getCart } from "@/lib/cart";
import { readCatalogBuyerDraft, writeCatalogBuyerDraft } from "@/lib/catalog-buyer-draft";
import { getModel } from "@/lib/catalog";
import {
  garmentColors, letteringLimit, orderQuantityLimit, routes,
  type CustomerConfiguration, type GarmentColor, type Lettering, type Product, type ProductBatch, type PurchaseFit, type PurchaseSelection, type Size, type VisitInput,
} from "@/lib/contracts";
import { createDefaultFit, getDefaultDimensionsForSize } from "@/lib/gb-constructor/utils/constructor";
import { constructorPreview } from "@/lib/gb-constructor/snapshot";
import { defaultLettering, orderedLettering } from "@/lib/lettering-options";
import { useSessionInscription } from "@/lib/session-inscription";
import { formatMoney } from "@/lib/utils";
import { useProductViewport, useProductZoom, usePurchaseSheet } from "./product-gestures";
import { ProductLook } from "./product-look";
import { useProductWardrobe } from "./product-wardrobe";
import { LetteringEditor, LetteringInput, LetteringOnGarment, type DraftLettering } from "./product-lettering";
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

// Seed the sheet and the line item from the same measurements even if the buyer never opens the sheet.
function startingFit(product:Product,size:Size):PurchaseFit {
  if (product.defaultFit && size===product.defaultSize) return product.defaultFit;
  const {sleeveMode,lengthCm,widthCm}=createDefaultFit(size,getDefaultDimensionsForSize(size));
  return {sleeveMode,lengthCm,widthCm};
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
  const authored = product.source === "partner";
  const fields = authored ? product.textFields ?? [] : [];
  const colors = useMemo(() => (
    (authored ? [product.color] : model?.colors ?? [product.color]).map(id => garmentColors.find(option => option.id === id)!)
  ), [authored, model, product.color]);
  const isAtelier = product.modelId === "atelier-collaba";
  const shareHomeInscription = isAtelier && product.source === "catalog";
  // A deliberately opened inscription editor and an account wardrobe revision keep their own source of truth.
  const buyerDraftKey = shareHomeInscription && !savedId && !focusInscription && !product.constructorDesignId
    ? "dropzone:catalog-fit-draft:v1:" + product.slug : null;
  const [buyerDraftReady,setBuyerDraftReady] = useState(!buyerDraftKey);
  const [buyerDraftChanged,setBuyerDraftChanged] = useState(false);
  const [sessionInscription, setSessionInscription] = useSessionInscription();
  const [size, setSize] = useState<Size>(() => {
    const initial=product.defaultSize ?? (product.sizes.includes("M") ? "M" : product.sizes[0]);
    return product.stockBySize?.[initial]===0 ? product.sizes.find(s=>product.stockBySize?.[s]) ?? initial : initial;
  });
  const [color, setColor] = useState(product.color);
  const [requestedQuantity, setQuantity] = useState(1);
  const [fit, setFit] = useState<PurchaseFit|undefined>(()=>startingFit(product,size));
  const [fitOpen, setFitOpen] = useState<boolean>();
  const fitTrigger = useRef<HTMLButtonElement>(null);
  const leftForSize = product.stockBySize?.[size];
  const quantityLimit = Math.min(orderQuantityLimit, leftForSize ?? orderQuantityLimit, batch?.remaining ?? orderQuantityLimit);
  const quantity = Math.min(requestedQuantity, Math.max(1, quantityLimit));
  const [option, setOption] = useState<"lettering" | "color">("lettering");
  const [draft, setDraft] = useState<DraftLettering[] | null>(null);
  const [active, setActive] = useState<number | null>(!authored && !savedId && focusInscription ? 0 : null);
  const [showBack, setShowBack] = useState(product.coverSide === "back");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(({ id }) => [id, ""])));
  const [fieldIndex, setFieldIndex] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ busy: boolean; image?: string; error?: string }>({ busy: true });
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const zoom = useProductZoom();
  const sheet = usePurchaseSheet(() => void buy());
  const { setRaised } = sheet;
  const receivePreview = useCallback((state: typeof preview) => {
    // A failed render needs its retry control visible above the compact bar.
    if (state.error) setRaised(false);
    setPreview(state);
  }, [setRaised]);
  const [adding, setAdding] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [error, setError] = useState("");
  const nextLayer = useRef(Math.max(1, product.lettering?.length ?? 0));
  const art = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const saveTrigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const visit = useRef<{ viewId?: string; request?: Promise<string> }>({});

  const baseline = product.inscription || (shareHomeInscription ? sessionInscription : "");
  const inheritedLayers = product.lettering?.map((layer, id) => ({ ...layer, id }))
    ?? (baseline || focusInscription ? [initialLettering(product, baseline)] : []);
  const layers = product.constructorDesignId ? [] : draft ?? inheritedLayers;
  const selected = option === "lettering" ? layers.find(({ id }) => id === active) : undefined;
  const selectedField = fieldIndex === null ? undefined : fields[fieldIndex];
  const missingField = fields.findIndex(({ id }) => !fieldValues[id]?.trim());
  const editing = Boolean(selected || selectedField);
  const page = useProductViewport(editing);

  const restore = useCallback(({ selection, color }: CustomerConfiguration) => {
    if (selection.kind === "custom") {
      const { size, color, inscription } = selection.design;
      setSize(size);
      setFit(startingFit(product,size));
      setColor(color);
      setDraft(inscription ? [initialLettering(product, inscription, color)] : []);
      return;
    }
    setSize(selection.size);
    setFit(selection.fit ?? startingFit(product,selection.size));
    setColor(color);
    if (product.constructorDesignId) {
      // Only fields still defined in this immutable revision are restorable.
      const saved = selection.customization?.fields;
      setFieldValues(Object.fromEntries((product.textFields ?? []).map(({ id }) => [id, saved?.[id] ?? ""])));
      return;
    }
    const lettering = selection.customization?.lettering ?? product.lettering;
    const draft = lettering?.map((layer, id) => ({ ...layer, id }))
      ?? (product.inscription ? [initialLettering(product, product.inscription, color)] : []);
    setDraft(draft);
    nextLayer.current = Math.max(1, draft.length);
  }, [product]);

  const selection = currentSelection();
  const wardrobe = useProductWardrobe(product, selection, savedId, restore, setError);
  const { restoring, restoreError, restoreNeedsLogin } = wardrobe;
  const editingLocked = !buyerDraftReady || restoring || wardrobe.busy || Boolean(restoreError) || adding || navigating;
  const previewPending = Boolean(product.constructorDesignId && (preview.busy || preview.error || !preview.image));
  const buyDisabled = editingLocked || !quantityLimit || previewPending;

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
    if (focusInscription) input.current?.focus({ preventScroll: true });
  }, [focusInscription]);

  useEffect(() => {
    if (!buyerDraftKey) return;
    const saved=readCatalogBuyerDraft(buyerDraftKey,product,colors.map(option=>option.id));
    if (saved) {
      setSize(saved.size);
      setColor(saved.color);
      setFit(saved.fit ?? startingFit(product,saved.size));
      setDraft(saved.lettering.map((layer,id)=>({...layer,id})));
      nextLayer.current=Math.max(1,saved.lettering.length);
      setBuyerDraftChanged(true);
    }
    setBuyerDraftReady(true);
  }, [buyerDraftKey,product,colors]);

  useEffect(() => {
    if (buyerDraftKey && buyerDraftReady && buyerDraftChanged) {
      writeCatalogBuyerDraft(buyerDraftKey,{size,color,fit,lettering:orderedLettering(layers)});
    }
  }, [buyerDraftKey,buyerDraftReady,buyerDraftChanged,size,color,fit,layers]);

  function saveLayers(next: DraftLettering[]) {
    if (buyerDraftKey) setBuyerDraftChanged(true);
    setDraft(next);
    const firstText = next[0]?.text ?? "";
    if (shareHomeInscription && firstText !== sessionInscription) setSessionInscription(firstText);
  }

  function updateLettering(id: number, changes: Partial<Lettering>) {
    saveLayers(layers.map((layer) => layer.id === id ? { ...layer, ...changes } : layer));
  }

  function selectLayer(id: number) {
    sheet.setRaised(false);
    setOption("lettering");
    setActive(id);
  }

  function openEditor() {
    setShowBack(false);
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
    input.current?.focus({ preventScroll: true });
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

  function changeSide(back: boolean) {
    if (back !== showBack) zoom.reset();
    setShowBack(back);
  }

  function editField(index: number) {
    // The partner defines the placement. Editing only chooses text and the
    // side on which to display it, never a new layer or another typeface.
    if (!fields[index]) return;
    sheet.setRaised(false);
    zoom.reset();
    setShowBack(fields[index].side === "back");
    flushSync(() => setFieldIndex(index));
    input.current?.focus({ preventScroll: true });
  }

  function finishEditing() {
    setFieldIndex(null);
    setActive(null);
    requestAnimationFrame(() => editTrigger.current?.focus({ preventScroll: true }));
  }

  function currentSelection(): Extract<PurchaseSelection, { kind: "product" }> {
    const base = { kind: "product" as const, slug: product.slug, size, fit, constructorDesignId: product.constructorDesignId };
    if (authored) {
      const values = Object.fromEntries(fields.map(({ id }) => [id, fieldValues[id]?.trim() ?? ""]));
      return fields.length ? { ...base, customization: { color: product.color, lettering: [], fields: values } } : base;
    }
    const lettering = orderedLettering(layers);
    const original = product.inscription ? [defaultLettering(product.modelId, product.inscription, product.color)] : [];
    const customization = product.lettering || color !== product.color || JSON.stringify(lettering) !== JSON.stringify(original)
      ? { color, lettering }
      : undefined;
    return { ...base, customization };
  }

  function openFit(trigger: HTMLButtonElement) {
    fitTrigger.current = trigger;
    setFitOpen(true);
  }

  function saveFit(size: Size, color: GarmentColor, fit?: PurchaseFit) {
    if (buyerDraftKey) setBuyerDraftChanged(true);
    setSize(size);
    setColor(color);
    setFit(fit);
    setFitOpen(false);
  }

  async function buy() {
    if (saving.current || buyDisabled) return;
    if (missingField !== -1) return editField(missingField);
    saving.current = true;
    setAdding(true);
    setError("");
    try {
      if (batch) {
        const inCart = getCart().reduce((count, item) => (
          !item.removeAt && item.selection.kind === "product" && item.selection.slug === product.slug
            ? count + item.quantity : count
        ), 0);
        const sameSize = getCart().reduce((count,item)=> !item.removeAt && item.selection.kind === "product"
          && item.selection.slug===product.slug && item.selection.size===size ? count+item.quantity : count,0);
        if (leftForSize !== undefined && sameSize + quantity > leftForSize)
          throw new Error(`Размер ${size} · осталось ${leftForSize} шт. В корзине уже ${sameSize} шт.`);
        if (inCart + quantity > batch.remaining) {
          throw new Error(`Осталось ${batch.remaining} шт. Учтите количество, которое уже в корзине.`);
        }
      }
      const visitId = product.source === "partner" ? await getVisitId() : undefined;
      addToCart({ ...selection, visitId }, {
        name: product.name, image: product.constructorDesignId && preview.image ? preview.image : product.image, price: product.price, color,
        originalColor: product.color,
        inscription: fields.length ? fields.map(({ id }) => fieldValues[id].trim()).join(" · ")
          : orderedLettering(layers).map(({ text }) => text).join(" · "),
      }, quantity);
      startNavigation(() => router.push(routes.cart, { scroll: false }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось добавить вещь в корзину.");
    } finally {
      saving.current = false;
      setAdding(false);
    }
  }

  return (
    <main className={styles.page} ref={page} data-page-surface="commerce" data-editing={editing}>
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

        <div className={styles.preview} data-two-sided={Boolean(product.constructorDesignId)} inert={editingLocked}>
          <div className={styles.stage} {...zoom.events}>
            <div className={styles.art} data-atelier={isAtelier} ref={art} style={zoom.style}>
              {product.constructorDesignId ? (
                <PersonalizedPreview key={previewAttempt} product={product} fields={fieldValues} size={size} fit={fit}
                  side={showBack ? "back" : "front"} className={styles.photo} onStateChange={receivePreview} />
              ) : <GarmentPhoto
                detail
                src={product.constructorDesignId ? constructorPreview(product.constructorDesignId, showBack ? "back" : "front") : product.image}
                alt={showBack ? product.name + ", вид сзади" : product.name} className={styles.photo}
                color={color} originalColor={model?.defaultColor ?? product.color} fetchPriority="high"
              />}
              {!showBack && layers.filter((layer) => layer.text.trim() || selected?.id === layer.id).map((layer) => (
                <LetteringOnGarment key={layer.id} layer={layer} art={art} readOnly={authored}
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
          <div className={styles.viewActions}>
            <Button size="icon" variant="outline" aria-label={zoom.zoomed ? "Сбросить масштаб" : "Приблизить вещь"}
              onClick={zoom.toggle}>{zoom.zoomed ? <ZoomOut aria-hidden /> : <ZoomIn aria-hidden />}</Button>
            {product.constructorDesignId && /^garment-buro-[678]$/.test(product.modelId) && (
              <ProductLook product={product} fields={fieldValues} size={size} fit={fit} back={showBack} />
            )}
            {product.constructorDesignId && !editing && (
              <Button variant="outline" onClick={() => changeSide(!showBack)}>
                <Rotate3D aria-hidden /> {showBack ? "Спереди" : "Сзади"}
              </Button>
            )}
          </div>
        </div>

        <div className={styles.sidebar}>
          {authored ? (fields.length > 0 || preview.error) && (
            <section className={styles.options} aria-label="Персонализация вещи" inert={editingLocked}>
              {selectedField ? (
                <div className={styles.letteringEditor}>
                  <LetteringInput input={input} text={fieldValues[selectedField.id] ?? ""}
                    placeholder={selectedField.example || "Введите текст"} maxLength={selectedField.maxLength}
                    label={`Текст надписи ${fieldIndex! + 1}`}
                    onChange={value => setFieldValues(current => ({ ...current, [selectedField.id]: value }))}
                    onDone={finishEditing} />
                  <p className={styles.fieldHint}>{selectedField.side === "front" ? "Спереди" : "Сзади"} · до {selectedField.maxLength} симв.</p>
                </div>
              ) : (
                <div className={styles.fieldList}>
                  {fields.map(({ id, side, example }, index) => (
                    <Button key={id} ref={index === 0 ? editTrigger : undefined} variant="outline"
                      onClick={() => editField(index)}>
                      <CaseSensitive aria-hidden />
                      <span>{fieldValues[id]?.trim() || example || `Надпись ${index + 1}`}</span>
                      <small>{side === "front" ? "Спереди" : "Сзади"}</small>
                    </Button>
                  ))}
                </div>
              )}
              {preview.error ? (
                <p role="alert" className={styles.fieldHint}>{preview.error} <button type="button" className="underline"
                  onClick={() => setPreviewAttempt(attempt => attempt + 1)}>Повторить</button></p>
              ) : !selectedField && (
                <p className={styles.fieldHint}>{missingField !== -1 ? "Замени пример своим текстом" : "Нажми на надпись, чтобы изменить"}</p>
              )}
            </section>
          ) : (
            <section className={styles.options} aria-label="Настройка вещи" inert={editingLocked}>
              <div className={styles.segmented} role="group" aria-label="Параметр настройки">
                <Button variant="secondary" className={styles.segment} aria-pressed={option === "lettering"}
                  onClick={() => { setShowBack(false); setOption("lettering"); }}><CaseSensitive className="size-4" aria-hidden /> Надпись</Button>
                <Button variant="secondary" className={styles.segment} aria-pressed={option === "color"}
                  onClick={() => setOption("color")}><StorefrontIcon name="color" className="size-3.5 opacity-100" /> Цвет</Button>
              </div>
              {option === "color" ? (
                <fieldset className={styles.fabricPalette}>
                  <legend className="sr-only">Цвет ткани</legend>
                  {colors.map(({ id, hex, name }) => (
                    <label key={id} className={styles.swatchOption}>
                      <input type="radio" name="garment-color" className="sr-only" value={id} aria-label={name}
                        checked={color === id} onChange={() => setColor(id)} />
                      <span className={styles.swatch} style={{ backgroundColor: (isAtelier && atelierSwatches[id]) || hex }} />
                    </label>
                  ))}
                </fieldset>
              ) : selected ? (
                <LetteringEditor layer={selected} input={input}
                  onChange={(changes) => updateLettering(selected.id, changes)}
                  onDone={finishEditing}
                />
              ) : (
                <Button ref={editTrigger} variant="outline" className={styles.addLettering} onClick={openEditor}>
                  <StorefrontIcon name="plus" className="size-3.5 opacity-100" /> {layers.some(({ text }) => text.trim()) ? "Изменить надпись" : "Добавить надпись"}
                </Button>
              )}
            </section>
          )}
          <SizePicker placement="purchase" size={size} onOpen={openFit} disabled={editingLocked} />
          <div className={styles.purchaseBar} data-raised={sheet.raised} {...sheet.events}>
            <button type="button" className={styles.purchaseHandle} data-cart-drag-handle
              aria-label={sheet.raised ? "Свернуть сведения о вещи" : "Раскрыть сведения о вещи"}
              aria-expanded={sheet.raised} aria-controls="product-description"
              onClick={() => sheet.setRaised(!sheet.raised)} />
            <div className={styles.purchaseCopy}>
              <h1 id="product-title">{product.name}</h1>
              <div id="product-description" className={styles.details}>
                <div>
                  <p>{product.description}</p>
                  <span>{colors.find(option => option.id === color)?.name} · {size}</span>
                  {batch && <span className={styles.batch}>{leftForSize === undefined || !batch.remaining ? batchLabel(batch) : leftForSize ? `${size} · осталось ${Math.min(leftForSize,batch.remaining)} шт.` : size+" · распродан"}</span>}
                </div>
              </div>
            </div>
            <div className={styles.purchase}>
              <strong className={styles.price} aria-label="Стоимость">{formatMoney(product.price * quantity)}</strong>
              {(error || restoring || restoreError) && (
                <div className={styles.notice}>
                  {error && <p className={styles.error} role="alert">{error}</p>}
                  {restoring && <p role="status">Загружаем конфигурацию…</p>}
                  {restoreError && <p className={styles.error} role="alert">{restoreError} <Link href={routes.product(product.slug)}>Открыть товар</Link></p>}
                </div>
              )}
              {restoreError ? restoreNeedsLogin && (
                <Button className={styles.signIn} ref={saveTrigger} onClick={() => wardrobe.setLoginOpen(true)} aria-haspopup="dialog">Войти по почте</Button>
              ) : (
                <div className={styles.purchaseFooter}>
                  {quantityLimit > 0 && <div className={styles.quantity} role="group" aria-label="Количество">
                    <Button variant="ghost" size="icon" aria-label="Уменьшить количество" disabled={quantity <= 1 || editingLocked} onClick={() => setQuantity(quantity - 1)}><StorefrontIcon name="minus" className="size-3.5 opacity-100" /></Button>
                    <output aria-label="Количество вещей">{quantity}</output>
                    <Button variant="ghost" size="icon" aria-label="Увеличить количество" disabled={quantity >= quantityLimit || editingLocked} onClick={() => setQuantity(quantity + 1)}><StorefrontIcon name="plus" className="size-3.5 opacity-100" /></Button>
                  </div>}
                  <div className={styles.purchaseActions}>
                    <Button className={styles.buy} loading={adding || navigating} disabled={buyDisabled} onClick={buy} aria-haspopup="dialog" data-cart-entry>
                      <StorefrontIcon name="bag" className="size-5 opacity-100" />
                      {!quantityLimit ? (batch?.remaining ? "Размер распродан" : "Партия распродана") : missingField === -1 ? "Купить" : "Ввести текст"}
                    </Button>
                    <Button ref={saveTrigger} className={styles.saveConfiguration} variant="outline" size="icon-lg"
                      loading={wardrobe.busy} disabled={editingLocked || (previewPending && !wardrobe.saved)}
                      type="button" title={wardrobe.label} aria-label={wardrobe.label}
                      onClick={() => {
                        if (wardrobe.shortcut) router.push(`${routes.customerWardrobe}?filter=created`);
                        else if (missingField !== -1) { if (!wardrobe.askGuestToSignIn()) editField(missingField); }
                        else void wardrobe.toggle();
                      }}>
                      {wardrobe.shortcut ? <Shirt aria-hidden /> : <Bookmark aria-hidden fill={wardrobe.saved ? "currentColor" : "none"} />}
                    </Button>
                  </div>
                </div>
              )}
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
      <CustomerSignIn open={wardrobe.loginOpen} onOpenChange={wardrobe.setLoginOpen} trigger={saveTrigger}
        onAuthenticated={() => wardrobe.onAuthenticated(missingField === -1 ? undefined : () => editField(missingField))} />
    </main>
  );
}
