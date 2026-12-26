"use client";

import { Rotate3D } from "lucide-react";
import { EditableFieldTargets } from "@/components/commerce/editable-field-targets";
import { stageProductCartHandoff, type ProductCartIntent } from "@/components/commerce/product-cart-handoff";
import { AppIcon } from "@/components/gb-constructor/AppIcon";
import { WardrobeButton } from "./wardrobe-button";
import { FabricOptions, FieldTools } from "./product-tools";
import dynamic from "next/dynamic";
import Image from "next/image";
import { ProductLink, useProductReturn } from "@/components/storefront/product-link";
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
import { getModel } from "@/lib/catalog";
import {
  garmentColors, type FieldBox, type FieldStyles, orderQuantityLimit, routes,
  type CustomerConfiguration, type GarmentColor, type Lettering, type Product, type ProductBatch, type PurchaseFit, type PurchaseSelection, type Size, type VisitInput,
} from "@/lib/contracts";
import { withLength, lengthScale, restoreLength } from "@/lib/gb-constructor/fit-guide";
import { createDefaultFit, getDefaultDimensionsForSize } from "@/lib/gb-constructor/utils/constructor";
import { defaultLettering, orderedLettering } from "@/lib/lettering-options";
import { formatMoney } from "@/lib/utils";
import { useProductViewport, useProductZoom } from "./product-gestures";
import { ProductLook } from "./product-look";
import { changedFieldStyles, useProductWardrobe } from "./product-wardrobe";
import { usePurchaseSheet } from "./purchase-sheet";
import { LetteringOnGarment } from "./product-lettering";
import styles from "./product-detail.module.css";
import { StorefrontIcon } from "./storefront-icon";

export type LinkTracking = Omit<VisitInput, "slug" | "viewId">;

const ProductFitDialog = dynamic(() => import("./product-fit-dialog").then(module => module.ProductFitDialog), { ssr: false });

function SizePicker({ size, onOpen, disabled }: {
  size?: Size;
  onOpen: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
}) {
  return (
    <button className={styles.sizePicker} type="button" aria-haspopup="dialog"
      disabled={disabled} onClick={event => onOpen(event.currentTarget)}>
      <span>Размер: {size ?? "—"}</span>
      <AppIcon name="size-filter" width={15} height={11} />
    </button>
  );
}

// Seed the sheet and the line item from the same measurements even if the buyer never opens the sheet.
function startingFit(product:Product,size:Size):PurchaseFit {
  const initial = createDefaultFit(size, getDefaultDimensionsForSize(size));
  const scale = lengthScale(size, product.fitGuide);
  const preset = product.defaultSize === size ? product.defaultFit : undefined;
  if (preset && preset.garmentLengthCm === undefined) return preset;
  const { sleeveMode, lengthCm, garmentLengthCm, widthCm } = preset
    ? restoreLength({ ...initial, ...preset }, scale) : withLength(initial, scale);
  return { sleeveMode, lengthCm, garmentLengthCm, widthCm };
}

function batchLabel(batch: ProductBatch) {
  if (!batch.remaining) return "Лимит выпуска исчерпан";
  return batch.total === undefined
    ? `Осталось ${batch.remaining} шт.`
    : `Осталось ${batch.remaining} из ${batch.total} шт.`;
}

export function ProductDetail({ product, batch, tracking, savedId }: {
  product: Product; batch?: ProductBatch; tracking: LinkTracking; focusInscription: boolean; savedId?: string;
}) {
  const router = useRouter();
  useProductReturn(product.slug, savedId);
  const model = getModel(product.modelId);
  const authored = product.source === "partner";
  const fields = authored ? product.textFields ?? [] : [];
  const colors = useMemo(() => (
    (authored ? [product.color] : model?.colors ?? [product.color]).map(id => garmentColors.find(option => option.id === id)!)
  ), [authored, model, product.color]);
  const isAtelier = product.modelId === "atelier-collaba";
  const [sizeConfirmed, setSizeConfirmed] = useState(false);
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
  const [savedLettering, setSavedLettering] = useState<Lettering[]>();
  const [styleChoices, setFieldStyles] = useState<FieldStyles>({});
  const fieldStyles = changedFieldStyles(product, styleChoices);
  const [showBack, setShowBack] = useState(product.coverSide === "back");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(({ id }) => [id, ""])));
  const [fieldIndex, setFieldIndex] = useState<number | null>(null);
  const [preview, setPreview] = useState<{ busy: boolean; image?: string; error?: string; boxes?: Record<string, FieldBox> }>({ busy: true });
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const zoom = useProductZoom();
  const sheet = usePurchaseSheet(buy);
  const { setRaised } = sheet;
  const receivePreview = useCallback((state: typeof preview) => {
    // A failed render needs its retry control visible above the compact bar.
    if (state.error) setRaised(false);
    setPreview(state);
  }, [setRaised]);
  const [adding, setAdding] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [error, setError] = useState("");
  const art = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const saveTrigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const visit = useRef<{ viewId?: string; request?: Promise<string> }>({});

  const layers = savedLettering ?? product.lettering
    ?? (product.inscription ? [defaultLettering(product.modelId, product.inscription, product.color)] : []);
  const selectedField = fieldIndex === null ? undefined : fields[fieldIndex];
  const missingField = fields.findIndex(({ id }) => !fieldValues[id]?.trim());
  const editing = Boolean(selectedField);
  const page = useProductViewport(editing);

  const restore = useCallback(({ selection, color }: CustomerConfiguration) => {
    setSizeConfirmed(true);
    if (selection.kind === "custom") {
      const { size, color, inscription } = selection.design;
      setSize(size);
      setFit(startingFit(product,size));
      setColor(color);
      setSavedLettering(inscription ? [defaultLettering(product.modelId, inscription, color)] : []);
      return;
    }
    setSize(selection.size);
    setFit(selection.fit ?? startingFit(product,selection.size));
    setColor(color);
    if (product.constructorDesignId) {
      // Only fields still defined in this immutable revision are restorable.
      const saved = selection.customization?.fields;
      setFieldStyles(selection.customization?.fieldStyles ?? {});
      setFieldValues(Object.fromEntries((product.textFields ?? []).map(({ id }) => [id, saved?.[id] ?? ""])));
      return;
    }
    if (product.source === "catalog") setSavedLettering(selection.customization?.lettering);
  }, [product]);

  const selection = sizeConfirmed ? currentSelection() : undefined;
  const wardrobe = useProductWardrobe(product, selection, savedId, restore, setError);
  const { restoring, restoreError, restoreNeedsLogin } = wardrobe;
  const editingLocked = restoring || Boolean(restoreError) || adding || navigating;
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
    void router.prefetch(routes.cart);
  }, [router]);

  function changeSide(back: boolean) {
    if (back !== showBack) zoom.reset();
    setShowBack(back);
  }

  function selectField(index: number) {
    if (editingLocked || !fields[index]) return;
    setRaised(false);
    changeSide(fields[index].side === "back");
    setFieldIndex(index);
  }

  function editField(index: number) {
    flushSync(() => selectField(index));
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }

  function finishEditing() {
    input.current?.blur();
    setFieldIndex(null);
  }

  function currentSelection(): Extract<PurchaseSelection, { kind: "product" }> {
    const base = { kind: "product" as const, slug: product.slug, size, fit, constructorDesignId: product.constructorDesignId };
    if (authored) {
      const values = Object.fromEntries(fields.map(({ id }) => [id, fieldValues[id]?.trim() ?? ""]));
      const styles = Object.keys(fieldStyles).length ? fieldStyles : undefined;
      return fields.length ? { ...base, customization: { color: product.color, lettering: [], fields: values, fieldStyles: styles } } : base;
    }
    const customization = color !== product.color || savedLettering?.length
      ? { color, lettering: savedLettering ?? [] } : undefined;
    return { ...base, customization };
  }

  function openFit(trigger: HTMLButtonElement) {
    finishEditing();
    fitTrigger.current = trigger;
    setFitOpen(true);
  }

  function saveFit(size: Size, color: GarmentColor, fit?: PurchaseFit) {
    setSizeConfirmed(true);
    setSize(size);
    setColor(color);
    setFit(fit);
    setFitOpen(false);
  }

  async function buy(handoff?: ProductCartIntent): Promise<boolean> {
    if (!selection || saving.current || buyDisabled) return false;
    if (missingField !== -1) { editField(missingField); return false; }
    const sourcePath = handoff ? window.location.pathname : undefined;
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
      if (handoff && (!handoff.isActive() || window.location.pathname !== sourcePath)) return false;
      addToCart({ ...selection, visitId }, {
        name: product.name, image: product.constructorDesignId && preview.image ? preview.image : product.image, price: product.price, color,
        originalColor: product.color,
        inscription: fields.length ? fields.map(({ id }) => fieldValues[id].trim()).join(" · ")
          : orderedLettering(layers).map(({ text }) => text).join(" · "),
      }, quantity);
      if (handoff) stageProductCartHandoff(handoff);
      startNavigation(() => router.push(routes.cart, { scroll: false }));
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось добавить вещь в корзину.");
      return false;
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
        <Link href={routes.home} className={styles.back} aria-label="Назад" replace
          onNavigate={event => {
            if (!history.state?.productReturn) return;
            event.preventDefault();
            router.back();
          }}>
          <StorefrontIcon name="back" />
          <span aria-hidden>Назад</span>
        </Link>
        <SizePicker size={sizeConfirmed ? size : undefined} onOpen={openFit} disabled={editingLocked} />

        <div className={styles.preview} data-two-sided={Boolean(product.constructorDesignId)} inert={editingLocked}>
          <div className={styles.stage} ref={zoom.stage} {...zoom.events}>
            <div className={styles.art} data-atelier={isAtelier} ref={art} style={zoom.style}>
              {product.constructorDesignId ? (
                <div className={styles.printCanvas}>
                  <PersonalizedPreview key={previewAttempt} product={product} fields={fieldValues} fieldStyles={fieldStyles}
                    size={size} fit={fit} side={showBack ? "back" : "front"} className={styles.photo} onStateChange={receivePreview} />
                  <EditableFieldTargets fields={fields} boxes={preview.boxes} values={fieldValues}
                    side={showBack ? "back" : "front"} active={fieldIndex} onSelect={selectField} onEdit={editField} />
                </div>
              ) : <GarmentPhoto detail src={product.image} alt={product.name} className={styles.photo}
                  color={color} originalColor={model?.defaultColor ?? product.color} fetchPriority="high" />}
              {!product.constructorDesignId && layers.map((layer, id) => (
                <LetteringOnGarment key={id} layer={{ ...layer, id }} art={art} readOnly active={false}
                  onSelect={() => {}} onChange={() => {}} onDuplicate={() => {}} onRemove={() => {}} canDuplicate={false} />
              ))}
            </div>
          </div>
          <div className={styles.viewActions}>
            {product.constructorDesignId && /^garment-buro-[678]$/.test(product.modelId) && (
              <ProductLook product={product} fields={fieldValues} fieldStyles={fieldStyles} size={size} fit={fit} back={showBack} />
            )}
            {product.constructorDesignId && !editing && (
              <Button variant="outline" onClick={() => changeSide(!showBack)}>
                <Rotate3D aria-hidden /> {showBack ? "Спереди" : "Сзади"}
              </Button>
            )}
          </div>
        </div>

      <div className={styles.sidebar}>
          <div className={styles.purchaseBar} ref={sheet.barRef} data-purchase-bar data-raised={sheet.raised} {...sheet.events}>
            <button type="button" className={styles.purchaseHandle} data-cart-drag-handle
              aria-label={sheet.raised ? "Свернуть сведения о вещи" : "Раскрыть сведения о вещи"}
              aria-expanded={sheet.raised} aria-controls="product-description"
              onClick={() => sheet.setRaised(!sheet.raised)} />
            <div className={styles.purchaseCopy}>
              <h1 id="product-title">{product.name}</h1>
              <div id="product-description" ref={sheet.detailsRef} className={styles.details}>
                <div ref={sheet.contentRef}>
                  <p>{product.description}</p>
                  <span>{colors.find(option => option.id === color)?.name}{sizeConfirmed && ` · ${size}`}</span>
                </div>
              </div>
            </div>
            <div className={styles.controls}>
              <div className={styles.tools} inert={editingLocked}>
                {fields.length > 0 ? (
                  <FieldTools fields={fields} values={fieldValues} fieldStyles={fieldStyles} index={fieldIndex}
                    input={input} edit={editField} onDone={finishEditing}
                    onText={(id, value) => setFieldValues(current => ({ ...current, [id]: value }))}
                    onStyle={(id, style) => setFieldStyles(current => ({ ...current, [id]: style }))} />
                ) : <FabricOptions colors={colors} color={color} atelier={isAtelier} onChange={value => {
                  setColor(value);
                }} />}
                {batch && !editing && <span className={styles.batch}>
                  {!sizeConfirmed || leftForSize === undefined || !batch.remaining ? batchLabel(batch)
                    : leftForSize ? `${size} · осталось ${Math.min(leftForSize, batch.remaining)} шт.` : size + " · недоступен"}
                </span>}
              </div>
              {preview.error ? (
                <p role="alert" className={styles.error}>{preview.error} <button type="button" className="underline"
                  onClick={() => setPreviewAttempt(attempt => attempt + 1)}>Повторить</button></p>
              ) : fields.length > 0 && !editing && (
                <p className={styles.fieldHint}>Дважды нажмите на надпись на вещи, чтобы изменить её</p>
              )}
            </div>
            <div className={styles.purchase}>
              <strong className={styles.price} aria-label="Стоимость">{formatMoney(product.price * quantity)}</strong>
              {(error || restoring || restoreError) && (
                <div className={styles.notice}>
                  {error && <p className={styles.error} role="alert">{error}</p>}
                  {restoring && <p role="status">Загружаем конфигурацию…</p>}
                  {restoreError && <p className={styles.error} role="alert">{restoreError} <ProductLink href={routes.product(product.slug)}>Открыть изделие</ProductLink></p>}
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
                    <Button className={styles.buy} loading={adding || navigating} disabled={buyDisabled} onClick={event => sizeConfirmed ? void buy() : openFit(event.currentTarget)} aria-haspopup="dialog" data-cart-entry>
                      <StorefrontIcon name="bag" className="size-5 opacity-100" />
                      {!quantityLimit ? (batch?.remaining ? "Размер недоступен" : "Лимит выпуска исчерпан") : !sizeConfirmed ? "Выбрать размер" : missingField === -1 ? "Изготовить" : "Ввести текст"}
                    </Button>
                    <WardrobeButton ref={saveTrigger} wardrobe={wardrobe}
                      disabled={!sizeConfirmed || editingLocked || (previewPending && !wardrobe.saved)}
                      onIncomplete={missingField === -1 ? undefined : () => editField(missingField)} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </article>
      <div aria-hidden="true" data-slot="product-bottom-surface" />
      {fitOpen !== undefined && (
        <ProductFitDialog sizeConfirmed={sizeConfirmed} open={fitOpen} onClose={() => setFitOpen(false)} onSave={saveFit} trigger={fitTrigger}
          product={product} previewImage={preview.image} colors={colors} size={size} color={color} fit={fit}
          originalColor={model?.defaultColor ?? product.color} remaining={batch?.remaining ?? orderQuantityLimit} />
      )}
      <CustomerSignIn open={wardrobe.loginOpen} onOpenChange={wardrobe.setLoginOpen} trigger={saveTrigger}
        onAuthenticated={() => wardrobe.onAuthenticated(missingField === -1 ? undefined : () => editField(missingField))} />
    </main>
  );
}
