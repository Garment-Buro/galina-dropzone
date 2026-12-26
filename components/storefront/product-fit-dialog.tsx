"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useMemo, type RefObject } from "react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { SizeFitModal } from "@/components/gb-constructor/SizeFitModal";
import { garmentColors, type GarmentColor, type Product, type PurchaseFit, type Size } from "@/lib/contracts";
import { constructorProduct } from "@/lib/gb-constructor/catalog";
import type { ConstructorProduct } from "@/lib/gb-constructor/product";
import { createDefaultFit, getProductDimensions } from "@/lib/gb-constructor/utils/constructor";
import styles from "./product-detail.module.css";

type ColorOption = (typeof garmentColors)[number];

function sizeCatalog(product: Product, colors: readonly ColorOption[], remaining: number): ConstructorProduct {
  const match = /^garment-buro-(\d+)$/.exec(product.modelId);
  const model = match ? constructorProduct(Number(match[1])) : undefined;

  return {
    schema_version: 1,
    fitGuide: product.fitGuide,
    id: model?.id ?? 1,
    title: product.name,
    price: product.price,
    stock_quantity: remaining,
    sizes: [...product.sizes],
    media_assets: [],
    images: [],
    variants: product.sizes.flatMap((size, sizeIndex) => colors.map(({ id, name, hex }, colorIndex) => {
      const known = model?.variants.find(variant => variant.size === size
        && (id === "milk" ? /^#(?:f|e)/i.test(variant.color_hex ?? "") : !/^#(?:f|e)/i.test(variant.color_hex ?? "")));
      return {
        id: sizeIndex * garmentColors.length + colorIndex + 1,
        size,
        color: name,
        color_hex: hex,
        stock_quantity: Math.min(remaining,product.stockBySize?.[size] ?? remaining),
        width_cm: known?.width_cm ?? null,
        height_cm: known?.height_cm ?? null,
        images: [],
      };
    })),
  };
}

export function ProductFitDialog({ sizeConfirmed, open, onClose, onSave, trigger, product, previewImage, colors, size, color, fit, originalColor, remaining }: {
  open: boolean;
  onClose: () => void;
  onSave: (size: Size, color: GarmentColor, fit?: PurchaseFit) => void;
  trigger: RefObject<HTMLButtonElement | null>;
  product: Product;
  previewImage?: string;
  colors: readonly ColorOption[];
  size: Size;
  sizeConfirmed: boolean;
  color: GarmentColor;
  fit: PurchaseFit | undefined;
  originalColor: GarmentColor;
  remaining: number;
}) {
  const hideSleeves = product.modelId === "rhinestone-denim";
  const catalog = useMemo(() => sizeCatalog(product, colors, remaining), [product, colors, remaining]);
  const colorName = colors.find(option => option.id === color)?.name ?? null;
  const initialFit = fit && { ...createDefaultFit(size, getProductDimensions(catalog, size, colorName)), ...fit };

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Backdrop data-overlay="fit" className={styles.fitBackdrop} />
        <Dialog.Viewport className={styles.fitViewport}>
          <Dialog.Popup className={styles.fitPopup} aria-label="Настройка посадки" finalFocus={trigger}>
            <SizeFitModal
              embedded
              hideSleeves={hideSleeves}
              product={catalog}
              productImageSrc={previewImage ?? product.image}
              sizeConfirmed={sizeConfirmed}
              selectedSize={size}
              selectedColor={colorName}
              selectedFit={initialFit ?? null}
              renderPreview={(selectedColor, src) => (
                <GarmentPhoto detail src={src} alt={product.name} color={colors.find(option => option.name === selectedColor)?.id ?? color}
                  originalColor={originalColor} className={styles.fitPhoto} />
              )}
              onClose={onClose}
              onSave={({ selectedSize, sleeveMode, lengthCm, garmentLengthCm, widthCm }, selectedColor) => {
                const garmentColor = colors.find(option => option.name === selectedColor);
                const garmentSize = product.sizes.find(option => option === selectedSize);
                if (garmentSize && garmentColor) {
                  onSave(garmentSize, garmentColor.id, { sleeveMode: hideSleeves ? "standard" : sleeveMode, lengthCm, garmentLengthCm, widthCm });
                }
              }}
            />
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
