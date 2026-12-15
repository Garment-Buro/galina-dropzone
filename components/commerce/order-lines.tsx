import { DesignViewer } from "./design-viewer";
import { Minus, Plus, Trash2 } from "lucide-react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { models } from "@/lib/catalog";
import { garmentColors, orderQuantityLimit, type CartItem } from "@/lib/contracts";
import { formatMoney, formatPurchaseFit } from "@/lib/utils";

const lineList = "divide-y divide-border border-y border-border";
const lineLayout = "grid grid-cols-[4rem_minmax(0,1fr)] gap-3 py-4 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto] sm:gap-4";
const linePhoto = "relative min-h-[82px] self-start overflow-hidden rounded-lg border border-border bg-card sm:min-h-24";
const lineDetails = "grid content-start gap-1 break-words";
const lineTotal = "col-start-2 flex flex-wrap items-center justify-between gap-2 sm:col-start-3 sm:flex-col sm:items-end";

export function OrderLinesSkeleton() {
  return (
    <ul className={lineList} aria-hidden="true">
      <li className={lineLayout}>
        <div className={linePhoto}><Skeleton className="absolute inset-2" /></div>
        <div className={lineDetails}>
          <Skeleton className="h-6 w-3/5" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-2/5" />
        </div>
        <div className={lineTotal}>
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-4 w-8" />
        </div>
      </li>
    </ul>
  );
}

export function OrderLines({
  items,
  onQuantityChange,
}: {
  items: CartItem[];
  onQuantityChange?: (id: string, delta: number | null) => void;
}) {
  return (
    <ul className={lineList}>
      {items.map((item) => {
        const size = item.selection.kind === "product" ? item.selection.size : item.selection.design.size;
        const fit = item.selection.kind === "product" ? item.selection.fit : undefined;
        const color = garmentColors.find((candidate) => candidate.id === item.color);
        const model = models.find((candidate) => candidate.image === item.image);

        return (
          <li key={item.id} className={lineLayout}>
            <div className={linePhoto}>
              <DesignViewer image={item.image} name={item.name} className="absolute inset-0 size-full cursor-zoom-in">
              <GarmentPhoto
                src={item.image}
                alt=""
                color={item.color}
                originalColor={model?.defaultColor ?? item.color}
                className="absolute inset-0 size-full object-contain p-2"
              />
              </DesignViewer>
            </div>
            <div className={lineDetails}>
              <h2 className="font-extrabold">{item.name}</h2>
              <p className="text-xs text-muted-foreground">{color?.name} · Размер {size}</p>
              {fit && <p className="text-xs text-muted-foreground">{formatPurchaseFit(fit, model?.id)}</p>}
              {item.inscription && <p className="text-xs text-muted-foreground">Надпись «{item.inscription}»</p>}
              <p className="text-xs font-semibold text-muted-foreground">{formatMoney(item.price)} за шт.</p>
            </div>
            <div className={lineTotal}>
              <strong className="whitespace-nowrap text-base font-extrabold">{formatMoney(item.price * item.quantity)}</strong>
              {onQuantityChange ? (
                <div className="flex items-center gap-1">
                  <div className="flex items-center rounded-lg border border-border">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9 hover:bg-muted"
                      aria-label={`Уменьшить количество: ${item.name}`}
                      disabled={item.quantity <= 1}
                      onClick={() => onQuantityChange(item.id, -1)}
                    >
                      <Minus aria-hidden="true" />
                    </Button>
                    <output className="min-w-6 text-center font-mono text-xs">{item.quantity}</output>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9 hover:bg-muted"
                      aria-label={`Увеличить количество: ${item.name}`}
                      disabled={item.quantity >= orderQuantityLimit}
                      onClick={() => onQuantityChange(item.id, 1)}
                    >
                      <Plus aria-hidden="true" />
                    </Button>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9 hover:bg-muted"
                    aria-label={`Убрать из корзины: ${item.name}`}
                    onClick={() => onQuantityChange(item.id, null)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <span className="whitespace-nowrap text-xs text-muted-foreground">{item.quantity} шт.</span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
