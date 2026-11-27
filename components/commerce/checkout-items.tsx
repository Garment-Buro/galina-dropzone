import { ChevronRight, Minus, Plus, Trash2 } from "lucide-react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { Button } from "@/components/ui/button";
import { models } from "@/lib/catalog";
import { garmentColors, orderQuantityLimit, type CartItem } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import styles from "./checkout.module.css";

export function CheckoutItems({ items, onQuantityChange }: {
  items: CartItem[];
  onQuantityChange: (id: string, delta: number | null) => void;
}) {
  const count = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <section className={styles.section} aria-labelledby="cart-items-heading">
      <h2 id="cart-items-heading">Корзина ({count})</h2>
      <ul className={styles.items}>
        {items.map((item) => {
          const size = item.selection.kind === "product" ? item.selection.size : item.selection.design.size;
          const color = garmentColors.find((option) => option.id === item.color)?.name;
          const model = models.find((option) => option.image === item.image);
          return (
            <li key={item.id} className={styles.item}>
              <div className={styles.thumbnail} data-atelier={model?.id === "atelier-collaba"}>
                <GarmentPhoto src={item.image} alt="" color={item.color} originalColor={model?.defaultColor ?? item.color} className={styles.photo} />
              </div>
              <div className={styles.itemInfo}>
                <h3>{item.name}</h3>
                <p>Цвет: {color?.toLocaleLowerCase("ru-RU") ?? "—"}</p>
                <p>Размер: {size}</p>
              </div>
              <div className={styles.itemSide}>
                <strong>{formatMoney(item.price * item.quantity)}</strong>
                <div className={styles.quantity} role="group" aria-label={`Количество: ${item.name}`}>
                  <Button variant="ghost" size="icon" aria-label={`Уменьшить количество: ${item.name}`} disabled={item.quantity <= 1} onClick={() => onQuantityChange(item.id, -1)}><Minus aria-hidden /></Button>
                  <output aria-label="Количество вещей">{item.quantity}</output>
                  <Button variant="ghost" size="icon" aria-label={`Увеличить количество: ${item.name}`} disabled={item.quantity >= orderQuantityLimit} onClick={() => onQuantityChange(item.id, 1)}><Plus aria-hidden /></Button>
                </div>
              </div>
              <details className={styles.itemDetails}>
                <summary>Дополнительные детали <ChevronRight size={12} aria-hidden /></summary>
                <div className={styles.itemDetailsContent}>
                  {item.inscription && <p>Надпись «{item.inscription}»</p>}
                  <p>{formatMoney(item.price)} за шт.</p>
                  <Button variant="destructive-outline" onClick={() => onQuantityChange(item.id, null)}>
                    <Trash2 aria-hidden /> Убрать из корзины
                  </Button>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
