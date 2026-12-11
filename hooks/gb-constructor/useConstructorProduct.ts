"use client";

import {
  useCallback,
  useMemo,
  useState,
} from "react";

import { constructorProduct } from "@/lib/gb-constructor/catalog";
import type { ConstructorDraftState, GarmentFit } from "@/lib/gb-constructor/types";
import {
  createDefaultFit,
  getProductDimensions,
} from "@/lib/gb-constructor/utils/constructor";
import { constructorSelectionStock, initialConstructorSelection } from '@/lib/gb-constructor/selection';

type Selection = { key: string | null; size: string; color: string | null; fit: GarmentFit | null };

export const useConstructorProduct = (productId: number, draft?: ConstructorDraftState) => {
  const product = constructorProduct(productId) ?? null;
  const [selection, setSelection] = useState<Selection>(() => ({
    key: draft ? String(productId) : null,
    size: draft?.customization.selectedSize ?? "",
    color: draft?.customization.selectedColor ?? null,
    fit: draft?.customization.fit ?? null,
  }));
  const key = String(productId);
  const defaultSelection = useMemo<Selection>(() => {
    const initial = initialConstructorSelection(product);
    const size = initial.size;
    return {
      key,
      size,
      color: initial.color,
      fit: product
        ? createDefaultFit(size, getProductDimensions(product, size, initial.color))
        : null,
    };
  }, [product, key]);
  const selectedSize = product
    ? selection.key === key
      ? selection.size
      : defaultSelection.size
    : "";
  const selectedFit = product
    ? selection.key === key
      ? selection.fit
      : defaultSelection.fit
    : null;
  const selectedColor = product
    ? selection.key === key ? selection.color : defaultSelection.color
    : null;
  const selectionAvailable = constructorSelectionStock(product, { size: selectedSize, color: selectedColor }) > 0;
  const [isSizeModalOpen, setIsSizeModalOpen] = useState(false);
  const handleSaveFit = useCallback(
    (fit: GarmentFit, color: string | null) => {
      if (!constructorSelectionStock(product, { size: fit.selectedSize, color })) return;
      setSelection({ key, size: fit.selectedSize, color, fit });
      setIsSizeModalOpen(false);
    },
    [product, key],
  );

  return {
    product,
    selectedSize,
    selectedColor,
    selectionAvailable,
    selectedFit,
    isSizeModalOpen,
    setIsSizeModalOpen,
    handleSaveFit,
  };
};
