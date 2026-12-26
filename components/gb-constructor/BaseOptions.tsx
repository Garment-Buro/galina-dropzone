"use client";

import { ChevronLeft, Layers, Palette, Shirt } from "lucide-react";
import { Children, type ReactNode } from "react";
import type { ConstructorPageController } from "@/hooks/gb-constructor/useConstructorPageController";
import { constructorSelectionStock, constructorVariant } from "@/lib/gb-constructor/selection";
import card from "./DecorationOptionCard.module.css";
import { getCaptionTransition } from "./DecorationOptionCard";
import panel from "./ConstructorWorkspace.module.css";
import { chunkArray, createProductFit } from "@/lib/gb-constructor/utils/constructor";
import styles from "./BaseOptions.module.css";

type Open = ConstructorPageController["openBasePicker"];

export function EmptyStage({ open }: { open: Open }) {
    return <div className={styles.empty}>
        <button type="button" onClick={() => open("model")}>
            <Shirt size={54} strokeWidth={1} />
            <strong>Выберите основу</strong>
            <span>Начните с модели, затем выберите<br/>материал и цвет</span>
        </button>
    </div>;
}

export function BaseOptions({ controller }: { controller: ConstructorPageController }) {
    if (controller.rail === "color" || controller.rail === "material") return <BaseVariants controller={controller} />;
    const open = controller.openBasePicker;
    const { product, selectedMaterial, selectedColor, selectedSize, catalog } = controller;
    const hex = constructorVariant(product, { size: selectedSize, color: selectedColor })?.color_hex;
    const cut = catalog.products.find(model => model.id === product?.id)?.cut;
    return <div className={styles.options} data-tour="base">
        <button type="button" onClick={() => open("model")}>
            <Shirt/><strong>Основа</strong><small>{cut || product?.title || "Выбрать"}</small>
        </button>
        <button type="button" onClick={() => open("material")} disabled={!product}>
            <Layers/><strong>Материал</strong><small>{selectedMaterial?.name || "—"}</small>
        </button>
        <button type="button" onClick={() => open("color")} disabled={!product}>
            {hex ? <span className={styles.sample} style={{ backgroundColor: hex }} /> : <Palette/>}
            <strong>Цвет</strong><small>{selectedColor || "—"}</small>
        </button>
    </div>;
}

function Option({ name, description, selected, disabled, swatch, onSelect, caption }: {
    caption: string;
    name: string; description?: string; selected: boolean; disabled?: boolean; swatch: ReactNode; onSelect: () => void;
}) {
    return <button type="button" className={card.card} onClick={onSelect} disabled={disabled}
        aria-pressed={selected} title={description ? name + " · " + description : name}>
        <span className={`${card.preview} ${styles.preview}`}>{swatch}</span>
        <span className={`${card.name} ${styles.name} ${caption}`}>{name}</span>
        {description && <small className={`${card.price} ${styles.description} ${caption}`}>{description}</small>}
    </button>;
}

function BaseVariants({ controller }: { controller: ConstructorPageController }) {
    const { product, selectedColor, selectedSize, selectedMaterial, materials, isPanelExpanded } = controller;
    const chooseColor = controller.rail === "color";
    const caption = getCaptionTransition(isPanelExpanded || controller.areDecorationCaptionsVisible);
    const variants = product?.variants ?? [];
    const colors = [...new Set(variants.map(variant => variant.color ?? ""))].map(color => {
        // A colour may only be stocked in other sizes. Make the change explicit before applying it.
        const inSize = constructorSelectionStock(product, { size: selectedSize, color }) > 0;
        const available = variants.find(variant => variant.color === color && variant.stock_quantity > 0);
        const size = inSize ? selectedSize : available?.size;
        return { color, size, hex: (available ?? variants.find(variant => variant.color === color))?.color_hex };
    });
    function choose(color: string, size?: string | null) {
        if (!size) return;
        const fit = size === selectedSize && controller.selectedFit
            ? controller.selectedFit : createProductFit(product, size, color);
        controller.changeColor(fit, color);
    }
    const options = chooseColor ? colors.map(option => (
                <Option key={option.color} name={option.color} caption={caption} selected={selectedColor === option.color}
                    description={!option.size ? "Нет в наличии" : controller.sizeConfirmed && option.size !== selectedSize ? "Выбери размер заново" : undefined}
                    disabled={!option.size}
                    swatch={<span className={styles.sample} style={{ backgroundColor: option.hex ?? undefined }}/>}
                    onSelect={() => choose(option.color, option.size)} />
            )) : materials.length ? materials.map(option => (
                <Option key={option.id} name={option.name} description={option.description} caption={caption}
                    selected={option.id === selectedMaterial?.id} swatch={<Layers size={24} strokeWidth={1.4}/>}
                    onSelect={() => controller.selectMaterial(option.id)} />
            )) : <p>Для этой основы нет доступных материалов.</p>;
    return <div className={panel.decorations} role="group" data-pinned
        aria-label={chooseColor ? "Выбор цвета" : "Выбор материала"}>
        <button type="button" className={card.card} aria-label="К параметрам заготовки"
            onClick={() => controller.setIsPanelExpanded(false)}>
            <span className={`${card.preview} ${styles.preview} ${styles.back}`}><ChevronLeft size={18}/></span>
            <span className={`${card.name} ${caption}`}>Назад</span>
        </button>
        <div className={`${panel.printScroller} scrollbar-hide`} data-decoration-scroller
            {...controller.captionEvents} onClickCapture={() => controller.setAreDecorationCaptionsVisible(true)}>
            {chunkArray(Children.toArray(options), 4).map((page, index) => (
                <div className={panel.printPage} key={index}>{page}</div>
            ))}
        </div>
    </div>;
}
