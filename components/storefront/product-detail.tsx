"use client";

import { CaseSensitive } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import "@fontsource/lobster/400.css";
import "@fontsource/ponomar/400.css";
import "@fontsource/russo-one/400.css";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { addToCart } from "@/lib/cart";
import { getModel } from "@/lib/catalog";
import {
  garmentColors, letteringLimit, orderQuantityLimit, routes,
  type GarmentColor, type Lettering, type Product, type Size, type VisitInput,
} from "@/lib/contracts";
import { useSessionInscription } from "@/lib/session-inscription";
import { formatMoney } from "@/lib/utils";
import { LetteringEditor, LetteringOnGarment, type DraftLettering } from "./product-lettering";
import styles from "./product-detail.module.css";
import { StorefrontIcon } from "./storefront-icon";

export type LinkTracking = Omit<VisitInput, "slug" | "viewId">;

const atelierSwatches: Partial<Record<GarmentColor, string>> = {
  graphite: "#6c6c6c", sand: "#c1b8ac", black: "#1c1c1c", milk: "#fff",
};
const letteringPosition: Record<string, readonly [number, number]> = {
  "atelier-collaba": [49, 50],
  "rhinestone-denim": [46, 48],
  "cropped-zip-hoodie": [53, 47],
  "workwear-jacket": [60, 42],
  "drop-shoulder-hoodie": [48, 49],
};

function initialLettering(product: Product, text: string, color = product.color): DraftLettering {
  const [x, y] = letteringPosition[product.modelId] ?? [50, 45];
  return {
    id: 0, text, x, y, scale: 1, font: "grotesk",
    color: color === "milk" || color === "sand" ? "#29292a" : "#f5f4f0",
  };
}

function orderedLettering(layers: DraftLettering[]): Lettering[] {
  return layers.filter(({ text }) => text.trim()).map(({ text, font, color, x, y, scale }) => ({
    text: text.trim(), font, color, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100,
    scale: Math.round(scale * 100) / 100,
  }));
}

function SizePicker({ placement, size, sizes, onChange }: {
  placement: "toolbar" | "purchase";
  size: Size;
  sizes: readonly Size[];
  onChange: (size: Size) => void;
}) {
  return (
    <label className={styles.sizePicker} data-placement={placement}>
      <span aria-hidden>Размер: {size}</span>
      <StorefrontIcon name="size" />
      <select aria-label="Размер" value={size} onChange={(event) => onChange(event.target.value as Size)}>
        {sizes.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
    </label>
  );
}

export function ProductDetail({ product, tracking, focusInscription }: {
  product: Product; tracking: LinkTracking; focusInscription: boolean;
}) {
  const router = useRouter();
  const model = getModel(product.modelId);
  const colors = (model?.colors ?? [product.color]).map((id) => garmentColors.find((option) => option.id === id)!);
  const isAtelier = product.modelId === "atelier-collaba";
  const shareHomeInscription = isAtelier && product.source === "catalog";
  const [sessionInscription, setSessionInscription] = useSessionInscription();
  const [size, setSize] = useState<Size>(product.defaultSize ?? (product.sizes.includes("M") ? "M" : product.sizes[0]));
  const [color, setColor] = useState(product.color);
  const [quantity, setQuantity] = useState(1);
  const [option, setOption] = useState<"lettering" | "color">("lettering");
  const [draft, setDraft] = useState<DraftLettering[] | null>(null);
  const [active, setActive] = useState<number | null>(focusInscription ? 0 : null);
  const [zoom, setZoom] = useState(100);
  const [adding, setAdding] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [error, setError] = useState("");
  const nextLayer = useRef(1);
  const art = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const visit = useRef<{ viewId?: string; request?: Promise<string> }>({});

  const baseline = product.inscription || (shareHomeInscription ? sessionInscription : "");
  const inheritedLayers = baseline || focusInscription ? [initialLettering(product, baseline)] : [];
  const layers = draft ?? inheritedLayers;
  const selected = option === "lettering" ? layers.find(({ id }) => id === active) : undefined;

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

  function saveLayers(next: DraftLettering[]) {
    setDraft(next);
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

  async function buy() {
    if (saving.current || navigating) return;
    saving.current = true;
    setAdding(true);
    setError("");
    const lettering = orderedLettering(layers);
    const original = product.inscription ? orderedLettering([initialLettering(product, product.inscription)]) : [];
    const customization = color !== product.color || JSON.stringify(lettering) !== JSON.stringify(original)
      ? { color, lettering }
      : undefined;

    try {
      const visitId = product.source === "partner" ? await getVisitId() : undefined;
      addToCart({ kind: "product", slug: product.slug, size, visitId, customization }, {
        name: product.name, image: product.image, price: product.price, color,
        originalColor: product.color,
        inscription: lettering.map(({ text }) => text).join(" · "),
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
    <main className={styles.page} data-page-surface="commerce">
      <article className={styles.layout} aria-labelledby="product-title">
        <Link href={routes.catalog} className={styles.back} aria-label="Назад в каталог">
          <StorefrontIcon name="back" />
          <span aria-hidden>Назад в каталог</span>
        </Link>
        <SizePicker placement="toolbar" size={size} sizes={product.sizes} onChange={setSize} />

        <div className={styles.preview}>
          <div className={styles.stage}>
            <div className={styles.art} data-atelier={isAtelier} ref={art} style={{ scale: zoom / 100 }}>
              <GarmentPhoto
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
          <div className={styles.purchaseCopy}>
            <h1 id="product-title">{product.name}</h1>
            <p>{product.description}</p>
          </div>
          <section className={styles.options} aria-label="Настройка вещи">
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
                      checked={color === id} onChange={() => setColor(id)} />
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

          <SizePicker placement="purchase" size={size} sizes={product.sizes} onChange={setSize} />
          <div className={styles.purchase} data-editing={Boolean(selected)}>
            <div className={styles.purchaseRow}>
              <strong aria-label="Стоимость">{formatMoney(product.price * quantity)}</strong>
              <div className={styles.quantity} role="group" aria-label="Количество">
                <Button variant="ghost" size="icon" aria-label="Уменьшить количество" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}><StorefrontIcon name="minus" className="size-3.5 opacity-100" /></Button>
                <output aria-label="Количество вещей">{quantity}</output>
                <Button variant="ghost" size="icon" aria-label="Увеличить количество" disabled={quantity >= orderQuantityLimit} onClick={() => setQuantity(quantity + 1)}><StorefrontIcon name="plus" className="size-3.5 opacity-100" /></Button>
              </div>
            </div>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <Button className={styles.buy} loading={adding || navigating} onClick={buy} aria-haspopup="dialog" data-cart-entry>
              <StorefrontIcon name="bag" className="size-5 opacity-100" /> Купить
            </Button>
          </div>
        </div>
      </article>
    </main>
  );
}
