"use client";

import { Image as ImageIcon, Layers3, Shirt } from "lucide-react";
import { CONSTRUCTOR_CATEGORIES } from "@/lib/gb-constructor/config/categories";
import type { K52FabricPreview } from "@/lib/gb-constructor/pattern-renderer/layout";
import type { HardwareCategory, HardwareVariant, TextDecoration } from "@/lib/gb-constructor/types";
import { DecorationOptionCard, TextOptionCards, UploadDecorationCard } from "./DecorationOptionCard";
import styles from "./PatternWorkspace.module.css";

const sections = [
    { key: "design", label: "Дизайн", Icon: ImageIcon },
    { key: "fit", label: "Посадка", Icon: Shirt },
    { key: "fabric", label: "Ткань", Icon: Layers3 },
] as const;

export type K52Section = typeof sections[number]["key"];

export function K52Navigation({ current, expanded, onSelect }: {
    current: K52Section;
    expanded: boolean;
    onSelect: (section: K52Section) => void;
}) {
    return <nav className={styles.mainNav} aria-label="Разделы конструктора К52">
        {sections.map(({ key, label, Icon }) => <button key={key} type="button" data-selected={current === key || undefined}
            aria-pressed={expanded && current === key} aria-controls="k52-bottom-sheet" onClick={() => onSelect(key)}>
            <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
            <span>{label}</span>
        </button>)}
    </nav>;
}

export type K52Catalog = {
    category: HardwareCategory;
    variants: readonly HardwareVariant[];
    onCategory: (category: HardwareCategory) => void;
    price: (variant: HardwareVariant) => string;
    canUpload: boolean;
};

export function K52DesignCatalog({ catalog, isText, onTextCategory, onText, fileTiles, selected, canAdd, onAdd, onUpload }: {
    catalog: K52Catalog;
    isText: boolean;
    onTextCategory: () => void;
    onText: (font: TextDecoration["fontId"], editable: boolean) => void;
    fileTiles: readonly { id: string; name: string; image: string }[];
    selected: ReadonlySet<string>;
    canAdd: boolean;
    onAdd: (id: string) => void;
    onUpload: () => void;
}) {
    return <>
        <div className={styles.catalogCategories} role="group" aria-label="Категории дизайна">
            <button type="button" aria-pressed={isText} onClick={onTextCategory}>Текст</button>
            {CONSTRUCTOR_CATEGORIES.map(({ id, name }) => <button key={id} type="button"
                aria-pressed={!isText && catalog.category === id} onClick={() => catalog.onCategory(id)}>{name}</button>)}
        </div>
        <div className={styles.catalogRail} role="group" aria-label={isText ? "Шрифты" : "Элементы каталога"}>
            {isText ? <TextOptionCards onAdd={onText} /> : <>
                {catalog.canUpload && <UploadDecorationCard variant="rail" onUpload={onUpload} />}
                {catalog.category === "prints" && fileTiles.map(({ id, name, image }) =>
                    <DecorationOptionCard key={id} variant="rail" priceLabel="Свой файл" selected={selected.has(id)}
                        disabled={!canAdd && !selected.has(id)} onSelect={onAdd}
                        decoration={{ id, name, src: image, categoryId: "prints", price: 0, defaultWidth: 92 }} />)}
                {catalog.variants.map((variant) => <DecorationOptionCard key={variant.id} variant="rail" decoration={variant}
                    priceLabel={catalog.price(variant)} selected={selected.has(variant.id)}
                    disabled={!canAdd && !selected.has(variant.id)} onSelect={onAdd} />)}
            </>}
        </div>
    </>;
}

const fabricColors = [
    { color: null, name: "Чёрный" },
    { color: "#555753", name: "Графит" },
    { color: "#a29282", name: "Песочный" },
    { color: "#e4ded1", name: "Молочный" },
] as const;

export function K52FabricPanel({ fabric, onChange }: { fabric: K52FabricPreview; onChange: (fabric: K52FabricPreview) => void }) {
    return <div className={styles.fabricPanel}>
        <div className={styles.fabricHeading}><h2>Ткань</h2><span>Предпросмотр на худи</span></div>
        <div className={styles.swatches} role="group" aria-label="Цвет ткани">
            {fabricColors.map(({ color, name }) => <button key={name} type="button" aria-pressed={color === fabric.color}
                onClick={() => onChange({ ...fabric, color })}>
                <span style={{ backgroundColor: color ?? "#252524" }} aria-hidden="true" />{name}
            </button>)}
        </div>
        <div className={styles.fabricTexture} role="group" aria-label="Фактура ткани">
            <span>Фактура</span>
            <button type="button" aria-pressed={fabric.relief === 1} onClick={() => onChange({ ...fabric, relief: 1 })}>Футер</button>
            <button type="button" aria-pressed={fabric.relief === 0} onClick={() => onChange({ ...fabric, relief: 0 })}>Гладкая</button>
        </div>
    </div>;
}
