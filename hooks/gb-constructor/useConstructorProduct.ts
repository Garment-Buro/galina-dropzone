"use client";

import { isPilotModel } from "@/lib/production/pilotModels";
import { useState } from "react";
import { constructorProduct, type ConstructorCatalog } from "@/lib/gb-constructor/catalog";
import type { ConstructorDraftState, GarmentFit } from "@/lib/gb-constructor/types";
import { lengthScale, restoreLength } from "@/lib/gb-constructor/fit-guide";
import { createProductFit } from "@/lib/gb-constructor/utils/constructor";
import { constructorSelectionStock, initialConstructorSelection } from "@/lib/gb-constructor/selection";

export function useConstructorProduct(catalog: ConstructorCatalog, initialId: number, draft?: ConstructorDraftState) {
    const findProduct = (id: number) => catalog.products.find(model => model.id === id);
    const [productId, setProductId] = useState(initialId);
    const current = findProduct(productId);
    // Keep retired bases readable for existing revisions.
    const product = current ?? (draft && productId === initialId ? constructorProduct(productId) : null) ?? null;
    const [isSizeModalOpen, setIsSizeModalOpen] = useState(false);
    const [selection, setSelection] = useState(() => {
        const { size, color } = initialConstructorSelection(product);
        const saved = draft?.customization;
        return {
            // A preview needs real dimensions even before a size is chosen.
            sizeConfirmed: saved?.selectedSize != null,
            size: saved?.selectedSize ?? size,
            color: saved?.selectedColor ?? color,
            materialId: saved?.selectedMaterialId,
            fit: saved?.fit ?? (product && !draft ? createProductFit(product, size, color) : null),
        };
    });
    const materials = current?.materials.filter(material => material.color === selection.color) ?? [];
    const selectedMaterial = selection.materialId === undefined ? materials[0] : materials.find(material => material.id === selection.materialId);
    const selectionAvailable = constructorSelectionStock(product, selection) > 0 && (!isPilotModel(productId) || Boolean(selectedMaterial));

    function selectModel(id: number) {
        const model = findProduct(id);
        if (!model || !model.stock_quantity || id === productId) return;
        const { size, color } = constructorSelectionStock(model, selection) > 0 ? selection : initialConstructorSelection(model);
        const fit = size === selection.size && selection.fit
            ? restoreLength(selection.fit, lengthScale(size, model.fitGuide))
            : createProductFit(model, size, color);
        setProductId(id);
        setSelection({ sizeConfirmed: false, size, color, fit, materialId: undefined });
    }

    function handleSaveFit(fit: GarmentFit, color: string | null, confirmSize: boolean) {
        if (!constructorSelectionStock(product, { size: fit.selectedSize, color })) return;
        setSelection({
            sizeConfirmed: confirmSize || (selection.sizeConfirmed && selection.size === fit.selectedSize),
            size: fit.selectedSize, color, fit,
            materialId: color === selection.color ? selection.materialId : undefined,
        });
        setIsSizeModalOpen(false);
    }

    return {
        product, selectModel, materials, selectedMaterial,
        selectMaterial: (materialId: number) => setSelection(previous => ({ ...previous, materialId })),
        sizeConfirmed: selection.sizeConfirmed, selectedSize: selection.size, selectedColor: selection.color, selectedFit: selection.fit,
        selectionAvailable, isSizeModalOpen, setIsSizeModalOpen, handleSaveFit,
    };
}
