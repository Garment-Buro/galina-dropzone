import { ChevronRight, Undo2 } from "lucide-react";
import { DesignViewer } from "./design-viewer";
import { useLayoutEffect, useRef, useState } from "react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { StorefrontIcon } from "@/components/storefront/storefront-icon";
import { Button } from "@/components/ui/button";
import { cartRemovalDelay, type CartEntry } from "@/lib/cart";
import { getCatalogProduct, getModel, models } from "@/lib/catalog";
import { garmentColors, orderQuantityLimit } from "@/lib/contracts";
import { letteringFontOptions, letteringInkOptions } from "@/lib/lettering-options";
import { formatMoney, formatPurchaseFit } from "@/lib/utils";
import styles from "./checkout.module.css";

type ChangeQuantity = (id: string, delta: number) => void;

function RemovalTime({ until }: { until: number }) {
  // Align a restored cart with the original deadline, without restarting the
  // indicator when a profile or delivery request finishes in the background.
  const [offset] = useState(() => Math.min(0, until - Date.now() - cartRemovalDelay));
  return <span aria-hidden className={styles.undoTime}>
    <span style={{ animationDuration: cartRemovalDelay + "ms", animationDelay: offset + "ms" }} />
  </span>;
}

function CheckoutItem({ item, onQuantityChange, onRestore }: {
  item: CartEntry;
  onQuantityChange: ChangeQuantity;
  onRestore: (id: string) => void;
}) {
  const { selection } = item;
  const pending = Boolean(item.removeAt);
  const sample = selection.kind === "product" && selection.sample;
  const size = selection.kind === "product" ? selection.size : selection.design.size;
  const color = garmentColors.find((option) => option.id === item.color)?.name;
  const model = models.find((option) => option.image === item.image);
  const fit = selection.kind === "product" ? selection.fit : undefined;
  const customization = selection.kind === "product" ? selection.customization : undefined;
  const lettering = customization?.lettering.filter(({ text }) => text.trim()) ?? [];
  const inscription = customization?.fields ? Object.values(customization.fields).join(" · ") : customization ? "" : (selection.kind === "custom" ? selection.design.inscription : item.inscription);
  const selectedColor = selection.kind === "custom" ? selection.design.color : customization?.color;
  const originalColor = item.originalColor ?? (selection.kind === "custom"
    ? getModel(selection.design.modelId)?.defaultColor
    : getCatalogProduct(selection.slug)?.color);
  const modifiedColor = originalColor && selectedColor !== originalColor
    ? garmentColors.find((option) => option.id === selectedColor)?.name
    : undefined;
  const decrease = useRef<HTMLButtonElement>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const nextFocus = useRef<"undo" | "decrease" | null>(null);

  useLayoutEffect(() => {
    if (pending && nextFocus.current === "undo") {
      nextFocus.current = null;
      undo.current?.focus({ preventScroll: true });
    } else if (!pending && nextFocus.current === "decrease") {
      nextFocus.current = null;
      decrease.current?.focus({ preventScroll: true });
    }
  }, [pending]);

  return (
    <li className={styles.item} data-removing={pending || undefined}>
      {item.removeAt && <RemovalTime key={item.removeAt} until={item.removeAt} />}
      <div className={styles.thumbnail} data-atelier={model?.id === "atelier-collaba"}>
        <DesignViewer image={item.image} name={item.name} className={styles.previewButton}>
          <GarmentPhoto src={item.image} alt="" color={item.color} originalColor={model?.defaultColor ?? item.color} className={styles.photo} />
        </DesignViewer>
      </div>
      <div className={styles.itemInfo}>
        <h3>{sample && !item.name.startsWith("Образец · ") && "Образец · "}{item.name}</h3>
        <p>Цвет: {color?.toLocaleLowerCase("ru-RU") ?? "—"}</p>
        <p>Размер: {size}</p>
        {fit && <p>{formatPurchaseFit(fit, model?.id)}</p>}
      </div>
      {!pending && <div className={styles.itemSide}>
        <strong>{formatMoney(item.price * item.quantity)}</strong>
        <div className={styles.quantity} data-sample={sample || undefined} role="group" aria-label={`Количество: ${item.name}`}>
          <Button
            ref={decrease} variant="ghost" size="icon" aria-label={`Уменьшить количество: ${item.name}`}
            onClick={(event) => {
              if (item.quantity === 1 && document.activeElement === event.currentTarget) nextFocus.current = "undo";
              onQuantityChange(item.id, -1);
            }}
          >
            <StorefrontIcon name="minus" />
          </Button>
          <output aria-label="Количество вещей">{item.quantity}</output>
          {!sample && (
            <Button variant="ghost" size="icon" aria-label={`Увеличить количество: ${item.name}`} disabled={item.quantity >= orderQuantityLimit} onClick={() => onQuantityChange(item.id, 1)}>
              <StorefrontIcon name="plus" />
            </Button>
          )}
        </div>
      </div>}
      {pending && (
        <div className={styles.itemUndo}>
          <p className="sr-only" role="status">Удаление можно отменить в течение пяти секунд</p>
          <Button
            ref={undo} type="button" variant="ghost" aria-label={`Отменить удаление: ${item.name}`} data-cart-undo={item.id}
            onClick={(event) => {
              if (document.activeElement === event.currentTarget) nextFocus.current = "decrease";
              onRestore(item.id);
            }}
          >
            <Undo2 aria-hidden size={15} /> Отменить
          </Button>
        </div>
      )}
      {(lettering.length > 0 || inscription || modifiedColor) && (
        <details className={styles.itemDetails}>
          <summary>Дополнительные детали <ChevronRight className={styles.itemChevron} size={12} aria-hidden /></summary>
          <ul className={styles.itemDetailsContent}>
            {lettering.map(({ text, font, color }, index) => {
              const fontName = letteringFontOptions.find((option) => option.value === font)?.label;
              const colorName = letteringInkOptions.find((option) => option.value === color?.toLowerCase())?.label ?? color;
              const settings = [fontName && `Шрифт: ${fontName}`, colorName && `Цвет печати: ${colorName}`].filter(Boolean).join(" · ");
              return (
                <li key={index}>
                  Надпись «{text}»
                  {settings && <small>{settings}</small>}
                </li>
              );
            })}
            {inscription && <li>Надпись «{inscription}»</li>}
            {modifiedColor && <li>Цвет ткани: {modifiedColor.toLocaleLowerCase("ru-RU")}</li>}
          </ul>
        </details>
      )}
    </li>
  );
}

export function CheckoutItems({ items, onQuantityChange, onRestore }: {
  items: CartEntry[];
  onQuantityChange: ChangeQuantity;
  onRestore: (id: string) => void;
}) {
  const count = items.reduce((sum, item) => sum + (item.removeAt ? 0 : item.quantity), 0);

  return (
    <section className={`${styles.section} ${styles.itemsSection}`} aria-labelledby="cart-items-heading">
      <h2 id="cart-items-heading">Корзина ({count})</h2>
      <ul className={styles.items}>
        {items.map((item) => <CheckoutItem key={item.id} item={item} onQuantityChange={onQuantityChange} onRestore={onRestore} />)}
      </ul>
    </section>
  );
}
