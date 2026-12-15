"use client";

import { Check, Layers, Palette, Shirt, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ConstructorPageController } from "@/hooks/gb-constructor/useConstructorPageController";
import { constructorSelectionStock, constructorVariant } from "@/lib/gb-constructor/selection";
import { createDefaultFit, getProductDimensions } from "@/lib/gb-constructor/utils/constructor";
import { ModelPickerDialog } from "./ModelPicker";
import styles from "./BaseOptions.module.css";

export type BaseDialog = "model" | "material" | "color";
type Open = (dialog: BaseDialog) => void;

export function EmptyStage({ open }: { open: Open }) {
    return <div className={styles.empty}>
        <button type="button" onClick={() => open("model")}>
            <Shirt size={54} strokeWidth={1} />
            <strong>Выберите основу</strong>
            <span>Начните с модели, затем выберите<br/>материал и цвет</span>
        </button>
    </div>;
}

export function BaseCards({ controller, open }: { controller: ConstructorPageController; open: Open }) {
    const { product, selectedMaterial, selectedColor, selectedSize, catalog } = controller;
    const hex = constructorVariant(product, { size: selectedSize, color: selectedColor })?.color_hex;
    const cut = catalog.products.find(model => model.id === product?.id)?.cut;
    return <div className={styles.options} data-tour="base">
        <button type="button" aria-haspopup="dialog" onClick={() => open("model")}>
            <Shirt/><strong>Основа</strong><small>{cut || product?.title || "Выбрать"}</small>
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => open("material")} disabled={!product}>
            <Layers/><strong>Материал</strong><small>{selectedMaterial?.name || "—"}</small>
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => open("color")} disabled={!product}>
            {hex ? <span className={styles.sample} style={{ backgroundColor: hex }} /> : <Palette/>}
            <strong>Цвет</strong><small>{selectedColor || "—"}</small>
        </button>
    </div>;
}

function Option({ name, description, selected, disabled, swatch, onSelect }: {
    name: string; description?: string; selected: boolean; disabled?: boolean; swatch?: ReactNode; onSelect: () => void;
}) {
    return <button type="button" className={styles.option} onClick={onSelect} disabled={disabled} aria-pressed={selected}>
        {swatch}<span>{name}{description && <small>{description}</small>}</span>
        {selected && <Check size={18}/>}
    </button>;
}

export function BasePicker({ dialog, controller, close }: {
    dialog: BaseDialog; controller: ConstructorPageController; close: () => void;
}) {
    const { product, selectedColor, selectedSize, selectedMaterial, materials, catalog } = controller;
    const [color, setColor] = useState(selectedColor);
    const [material, setMaterial] = useState(selectedMaterial?.id);
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const node = ref.current;
        if (!node) return;
        node.showModal();
        return () => node.close();
    }, []);
    if (dialog === "model") return <ModelPickerDialog catalog={catalog} currentId={product?.id} close={close}
        onSelect={id => { controller.selectBase(id); close(); }} />;
    const chooseColor = dialog === "color";
    const variants = product?.variants ?? [];
    const colors = [...new Set(variants.map(variant => variant.color ?? ""))].map(color => {
        // A colour may only be stocked in other sizes. Make the change explicit before applying it.
        const inSize = constructorSelectionStock(product, { size: selectedSize, color }) > 0;
        const available = variants.find(variant => variant.color === color && variant.stock_quantity > 0);
        const size = inSize ? selectedSize : available?.size;
        return { color, size, hex: (available ?? variants.find(variant => variant.color === color))?.color_hex };
    });
    const targetSize = colors.find(option => option.color === color)?.size;
    const valid = chooseColor ? Boolean(targetSize) : material !== undefined;
    function apply() {
        if (chooseColor && targetSize) {
            const fit = targetSize === selectedSize && controller.selectedFit
                ? controller.selectedFit : createDefaultFit(targetSize, getProductDimensions(product, targetSize, color));
            controller.handleSaveFit(fit, color);
        } else if (material !== undefined) controller.selectMaterial(material);
        close();
    }
    return <dialog ref={ref} aria-labelledby="base-picker-title" className={styles.dialog} onCancel={close}>
        <div className={styles.heading}>
            <h2 id="base-picker-title">{chooseColor ? "Выбор цвета" : "Выбор материала"}</h2>
            <button type="button" aria-label="Закрыть" onClick={close}><X size={20}/></button>
        </div>
        <p>{product?.title} · {chooseColor ? selectedSize : selectedColor}</p>
        {chooseColor ? colors.map(option => {
            return <Option key={option.color} name={option.color} selected={color === option.color}
                description={!option.size ? "Нет в наличии" : option.size !== selectedSize ? `Размер изменится на ${option.size}` : undefined}
                disabled={!option.size}
                swatch={<span className={styles.sample} style={{ backgroundColor: option.hex ?? undefined }}/>}
                onSelect={() => setColor(option.color)} />;
        }) : materials.length ? materials.map(option => (
            <Option key={option.id} name={option.name} description={option.description}
                selected={option.id === material} onSelect={() => setMaterial(option.id)} />
        )) : <p>Для этой основы нет доступных материалов.</p>}
        <button type="button" className={styles.apply} disabled={!valid} onClick={apply}>Применить</button>
    </dialog>;
}
