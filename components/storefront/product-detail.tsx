"use client";

import { Rotate3D } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import "@fontsource/lobster/400.css";
import "@fontsource/ponomar/400.css";
import "@fontsource/russo-one/400.css";
import { PersonalizedPreview, type PersonalizedPreviewState } from "@/components/commerce/personalized-preview";
import { EditableFieldTargets } from "@/components/commerce/editable-field-targets";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { ConstructorSizeButton } from "@/components/gb-constructor/ConstructorHeader";
import { CustomerSignIn } from "@/components/customer/sign-in";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { addToCart, getCart } from "@/lib/cart";
import { getModel } from "@/lib/catalog";
import {
  garmentColors, orderQuantityLimit, routes,
  type CustomerConfiguration, type FieldStyles, type GarmentColor, type Lettering, type Product, type ProductBatch, type PurchaseFit, type PurchaseSelection, type Size, type VisitInput,
} from "@/lib/contracts";
import { createDefaultFit, getDefaultDimensionsForSize } from "@/lib/gb-constructor/utils/constructor";
import { defaultLettering, orderedLettering } from "@/lib/lettering-options";
import { formatMoney } from "@/lib/utils";
import { useProductViewport, useProductZoom } from "./product-gestures";
import { stageProductCartHandoff, type ProductCartIntent } from "../commerce/product-cart-handoff";
import { usePurchaseSheet } from "./purchase-sheet";
import { ProductLook } from "./product-look";
import { useProductWardrobe } from "./product-wardrobe";
import { WardrobeButton } from "./wardrobe-button";
import { FabricOptions, FieldTools } from "./product-tools";
import toolStyles from "./product-tools.module.css";
import styles from "./product-detail.module.css";
import { StorefrontIcon } from "./storefront-icon";

export type LinkTracking = Omit<VisitInput, "slug" | "viewId">;

const ProductFitDialog = dynamic(() => import("./product-fit-dialog").then(module => module.ProductFitDialog), { ssr: false });

function SizePicker({ placement, size, onOpen, disabled }: {
  placement: "toolbar" | "purchase";
  size: Size;
  onOpen: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
}) {
  return (
    <ConstructorSizeButton label={`Размер: ${size}`} className={styles.sizePicker} data-placement={placement}
      aria-haspopup="dialog" disabled={disabled} onClick={event => onOpen(event.currentTarget)} />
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
  const [legacyLettering, setLegacyLettering] = useState<Lettering[]>();
  const [customSnapshot, setCustomSnapshot] = useState(false);
  const [showBack, setShowBack] = useState(product.coverSide === "back");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(({ id }) => [id, ""])));
  const [fieldIndex, setFieldIndex] = useState<number | null>(null);
  const [highlightedField, setHighlightedField] = useState<number | null>(null);
  const [fieldStyles, setFieldStyles] = useState<FieldStyles>({});
  const [preview, setPreview] = useState<PersonalizedPreviewState>({ busy: true });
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
  const input = useRef<HTMLInputElement>(null);
  const controls = useRef<HTMLElement>(null);
  const saveTrigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const visit = useRef<{ viewId?: string; request?: Promise<string> }>({});

  const lockedLegacyColor = Boolean(legacyLettering?.length);
  const fittingColors = lockedLegacyColor ? colors.filter(option => option.id === color) : colors;
  const layers = product.constructorDesignId ? [] : legacyLettering ?? product.lettering
    ?? (product.inscription ? [defaultLettering(product.modelId, product.inscription, product.color)] : []);
  const missingField = fields.findIndex(({ id }) => !fieldValues[id]?.trim());
  const editing = fieldIndex !== null;
  const page = useProductViewport(editing);

  const restore = useCallback(({ selection, color }: CustomerConfiguration) => {
    if (selection.kind === "custom") {
      const { size, color, inscription } = selection.design;
      setSize(size);
      setFit(startingFit(product,size));
      setColor(color);
      setCustomSnapshot(Boolean(inscription));
      setLegacyLettering(inscription ? [defaultLettering(product.modelId, inscription, color)] : []);
      return;
    }
    setCustomSnapshot(false);
    setSize(selection.size);
    setFit(selection.fit ?? startingFit(product,selection.size));
    setColor(color);
    if (product.constructorDesignId) {
      // Only fields still defined in this immutable revision are restorable.
      const saved = selection.customization?.fields;
      setFieldValues(Object.fromEntries((product.textFields ?? []).map(({ id }) => [id, saved?.[id] ?? ""])));
      const savedStyles = selection.customization?.fieldStyles;
      setFieldStyles(Object.fromEntries((product.textFields ?? []).flatMap(({ id }) =>
        savedStyles && Object.hasOwn(savedStyles, id) ? [[id, savedStyles[id]]] : [])));
      return;
    }
    setLegacyLettering(selection.customization?.lettering.length ? selection.customization.lettering : undefined);
  }, [product]);

  const selection = currentSelection();
  const wardrobe = useProductWardrobe(product, selection, savedId, restore, setError);
  const { restoring, restoreError, restoreNeedsLogin } = wardrobe;
  const editingLocked = restoring || Boolean(restoreError) || adding || navigating;
  const previewPending = Boolean(product.constructorDesignId && (preview.busy || preview.error || !preview.image));
  const buyDisabled = editingLocked || editing || customSnapshot || !quantityLimit || previewPending;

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
    if (focusInscription && !savedId) controls.current?.querySelector<HTMLButtonElement>("[data-field-chip]")?.focus({ preventScroll: true });
  }, [focusInscription, savedId]);

  function changeSide(back: boolean) {
    if (back !== showBack) {
      zoom.reset();
      setHighlightedField(null);
    }
    setShowBack(back);
  }

  function editField(index: number) {
    // The author controls which layers may be edited and keeps their geometry.
    if (!fields[index]) return;
    sheet.setRaised(false);
    zoom.reset();
    setShowBack(fields[index].side === "back");
    flushSync(() => {
      setFieldIndex(index);
      setHighlightedField(index);
    });
    input.current?.focus({ preventScroll: true });
  }

  function finishEditing() {
    setFieldIndex(null);
    setHighlightedField(null);
    requestAnimationFrame(() => controls.current?.querySelector<HTMLButtonElement>(`[data-field-chip="${fieldIndex}"]`)?.focus({ preventScroll: true }));
  }

  function currentSelection(): Extract<PurchaseSelection, { kind: "product" }> {
    const base = { kind: "product" as const, slug: product.slug, size, fit, constructorDesignId: product.constructorDesignId };
    if (authored) {
      const values = Object.fromEntries(fields.map(({ id }) => [id, fieldValues[id]?.trim() ?? ""]));
      const activeStyles = Object.fromEntries(fields.flatMap(({ id }) =>
        Object.hasOwn(fieldStyles, id) ? [[id, fieldStyles[id]]] : []));
      return fields.length ? { ...base, customization: {
        color: product.color, lettering: [], fields: values,
        ...(Object.keys(activeStyles).length && { fieldStyles: activeStyles }),
      } } : base;
    }
    const customization = legacyLettering?.length || color !== product.color
      ? { color, lettering: orderedLettering(legacyLettering ?? []) }
      : undefined;
    return { ...base, customization };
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
  }

  async function buy(handoff?: ProductCartIntent): Promise<boolean> {
    if (saving.current || buyDisabled) return false;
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
        <Link href={savedId ? `${routes.customerWardrobe}?filter=created` : routes.catalog} className={styles.back}
          aria-label={savedId ? "Назад в мой шкаф" : "Назад в каталог"}>
          <StorefrontIcon name="back" />
          <span aria-hidden>{savedId ? "Назад в мой шкаф" : "Назад в каталог"}</span>
        </Link>
        <SizePicker placement="toolbar" size={size} onOpen={openFit} disabled={editingLocked || customSnapshot} />

        <div className={styles.preview} data-two-sided={Boolean(product.constructorDesignId)} inert={editingLocked}>
          <div ref={zoom.stage} className={styles.stage} {...zoom.events}>
            <div className={styles.art} data-atelier={isAtelier} style={zoom.style}>
              {product.constructorDesignId ? (
                <PersonalizedPreview key={previewAttempt} product={product} fields={fieldValues} fieldStyles={fieldStyles} size={size} fit={fit}
                  side={showBack ? "back" : "front"} className={styles.photo} onStateChange={receivePreview} />
              ) : <GarmentPhoto
                detail
                src={product.image}
                alt={showBack ? product.name + ", вид сзади" : product.name} className={styles.photo}
                color={color} originalColor={model?.defaultColor ?? product.color} fetchPriority="high"
              />}
              {!showBack && layers.filter(layer => layer.text.trim()).map((layer, index) => (
                <span key={index} className={styles.letteringLayer} style={{ left: `${layer.x}%`, top: `${layer.y}%` }}>
                  <span className={styles.letteringText} data-font={layer.font}
                    style={{ color: layer.color, fontSize: `${layer.scale * 6.1}cqw`, pointerEvents: "none" }}>{layer.text}</span>
                </span>
              ))}
              {product.constructorDesignId && (
                <EditableFieldTargets fields={fields} boxes={preview.boxes} side={showBack ? "back" : "front"}
                  active={highlightedField} values={fieldValues} onSelect={setHighlightedField} onEdit={editField} />
              )}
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
          <SizePicker placement="purchase" size={size} onOpen={openFit} disabled={editingLocked || customSnapshot} />
          <div className={styles.purchaseBar} ref={sheet.barRef} data-raised={sheet.raised} {...sheet.events}>
            <button type="button" className={styles.purchaseHandle} data-cart-drag-handle
              aria-label={sheet.raised ? "Свернуть сведения о вещи" : "Раскрыть сведения о вещи"}
              aria-expanded={sheet.raised} aria-controls="product-description"
              onClick={() => sheet.setRaised(!sheet.raised)} />
            <div className={styles.purchaseCopy}>
              <h1 id="product-title">{product.name}</h1>
              <div id="product-description" ref={sheet.detailsRef} className={styles.details}>
                <div ref={sheet.contentRef}>
                  <p>{product.description}</p>
                  <div className={styles.detailMeta}>
                    <span>{colors.find(option => option.id === color)?.name} · {size}</span>
                    {batch && <span className={styles.batch}>{leftForSize === undefined || !batch.remaining ? batchLabel(batch) : leftForSize ? `${size} · осталось ${Math.min(leftForSize,batch.remaining)} шт.` : size+" · распродан"}</span>}
                  </div>
                </div>
              </div>
            </div>
            <div className={styles.purchasePanel}>
              {(fields.length > 0 || colors.length > 1 || preview.error) && (
                <section ref={controls} className={toolStyles.controls} data-slot="product-customization-controls"
                  aria-label="Настройка вещи" inert={editingLocked || customSnapshot}>
                  {colors.length > 1 && (lockedLegacyColor
                    ? <p>Цвет сохранённой конфигурации: {colors.find(option => option.id === color)?.name}.</p>
                    : <FabricOptions colors={colors} color={color} onChange={setColor} atelier={isAtelier} />)}
                  {fields.length > 0 && <FieldTools fields={fields} values={fieldValues} fieldStyles={fieldStyles}
                    index={fieldIndex} input={input} edit={editField} onDone={finishEditing}
                    onText={(id, value) => setFieldValues(current => ({ ...current, [id]: value }))}
                    onStyle={(id, value) => setFieldStyles(current => ({ ...current, [id]: value }))} />}
                  {preview.error && (
                    <p role="alert">{preview.error} <button type="button" className="underline"
                      onClick={() => setPreviewAttempt(attempt => attempt + 1)}>Повторить</button></p>
                  )}
                </section>
              )}
              <div className={styles.purchase}>
                <strong className={styles.price} aria-label="Стоимость">{formatMoney(product.price * quantity)}</strong>
                {(error || restoring || restoreError || customSnapshot) && (
                  <div className={styles.notice}>
                    {error && <p className={styles.error} role="alert">{error}</p>}
                    {customSnapshot && <p>Старая конфигурация из конструктора доступна здесь только для просмотра.{" "}
                      <Link href={routes.product(product.slug)}>Открыть товар</Link></p>}
                    {restoring && <p role="status">Загружаем конфигурацию…</p>}
                    {restoreError && <p className={styles.error} role="alert">{restoreError} <Link href={routes.product(product.slug)}>Открыть товар</Link></p>}
                  </div>
                )}
                {restoreError ? restoreNeedsLogin && (
                  <Button className={styles.signIn} ref={saveTrigger} onClick={() => wardrobe.setLoginOpen(true)} aria-haspopup="dialog">Войти по почте</Button>
                ) : (
                  <div className={styles.purchaseFooter}>
                    {quantityLimit > 0 && !customSnapshot && <div className={styles.quantity} role="group" aria-label="Количество">
                      <Button variant="ghost" size="icon" aria-label="Уменьшить количество" disabled={quantity <= 1 || editingLocked} onClick={() => setQuantity(quantity - 1)}><StorefrontIcon name="minus" className="size-3.5 opacity-100" /></Button>
                      <output aria-label="Количество вещей">{quantity}</output>
                      <Button variant="ghost" size="icon" aria-label="Увеличить количество" disabled={quantity >= quantityLimit || editingLocked} onClick={() => setQuantity(quantity + 1)}><StorefrontIcon name="plus" className="size-3.5 opacity-100" /></Button>
                    </div>}
                    <div className={styles.purchaseActions}>
                      <Button className={styles.buy} loading={adding || navigating} disabled={buyDisabled} onClick={() => void buy()} aria-haspopup="dialog" data-cart-entry>
                        <StorefrontIcon name="bag" className="size-5 opacity-100" />
                        {!quantityLimit ? (batch?.remaining ? "Размер распродан" : "Партия распродана") : missingField === -1 ? "Купить" : "Ввести текст"}
                      </Button>
                      <WardrobeButton ref={saveTrigger} wardrobe={wardrobe}
                        disabled={editingLocked || (previewPending && !wardrobe.saved)}
                        onIncomplete={missingField !== -1 ? () => editField(missingField) : undefined} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </article>
      <div aria-hidden="true" data-slot="product-bottom-surface" />
      {fitOpen !== undefined && (
        <ProductFitDialog open={fitOpen} onClose={() => setFitOpen(false)} onSave={saveFit} trigger={fitTrigger}
          product={product} colors={fittingColors} size={size} color={color} fit={fit}
          originalColor={model?.defaultColor ?? product.color} remaining={batch?.remaining ?? orderQuantityLimit} />
      )}
      <CustomerSignIn open={wardrobe.loginOpen} onOpenChange={wardrobe.setLoginOpen} trigger={saveTrigger}
        onAuthenticated={() => wardrobe.onAuthenticated(missingField === -1 ? undefined : () => editField(missingField))} />
    </main>
  );
}
