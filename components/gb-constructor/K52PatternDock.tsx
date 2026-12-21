"use client";

import type { ReactNode } from "react";
import { Check, Image as ImageIcon, Shirt, SwatchBook } from "lucide-react";
import { CONSTRUCTOR_CATEGORIES } from "@/lib/gb-constructor/config/categories";
import type { K52FabricPreview } from "@/lib/gb-constructor/pattern-renderer/layout";
import type { GarmentFit, HardwareCategory, HardwareVariant, TextDecoration } from "@/lib/gb-constructor/types";
import { DecorationOptionCard, TextOptionCards, UploadDecorationCard } from "./DecorationOptionCard";
import styles from "./PatternWorkspace.module.css";

const sections = [
    { key: "design", label: "Дизайн", Icon: ImageIcon },
    { key: "fit", label: "Посадка", Icon: Shirt },
    { key: "fabric", label: "Ткань", Icon: SwatchBook },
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
            <Icon size={22} strokeWidth={1.65} aria-hidden="true" />
            <span>{label}</span>
        </button>)}
    </nav>;
}

export type K52Catalog = {
    sizes: { size: string; stock: number }[];
    pickSize: (size: string) => void;
    sizeRequest?: { size: string };
    fit: GarmentFit;
    onFit: (value: GarmentFit) => void;
    category: HardwareCategory;
    variants: readonly HardwareVariant[];
    onCategory: (category: HardwareCategory) => void;
    price: (variant: HardwareVariant) => string;
    canUpload: boolean;
};

export function K52DesignCatalog({ catalog, finish, isText, onTextCategory, onText, fileTiles, selected, canAdd, onAdd, onUpload }: {
    catalog: K52Catalog;
    finish?: ReactNode;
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
                aria-pressed={!isText && catalog.category === id} onClick={event => {
                    event.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
                    catalog.onCategory(id);
                }}>{id === "rivets" ? "Заклёпки" : name}</button>)}
        </div>
        {(!isText && finish) || <div key={isText ? "text" : catalog.category} className={styles.catalogRail} data-text={isText || undefined} role="group" aria-label={isText ? "Шрифты" : "Элементы каталога"}>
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
        </div>}
    </>;
}

const fabricColors = [
    { color: null, name: "Чёрный" },
    { color: "#555753", name: "Графит" },
    { color: "#a29282", name: "Песочный" },
    { color: "#e4ded1", name: "Молочный" },
] as const;

const finishes = [
    ["base", "Базовая"], ["wash", "Варка"], ["brushed", "Ворс"], ["vintage", "Винтаж"],
] as const;

export function K52FabricPanel({ fabric, onChange }: { fabric: K52FabricPreview; onChange: (fabric: K52FabricPreview) => void }) {
    return <section className={styles.fabricPanel} aria-label="Ткань">
        <div className={styles.fabricHeading}><h2>Обработка ткани</h2><span>Демообразцы</span></div>
        <div className={styles.fabricCards} role="group" aria-label="Обработка ткани">
            {finishes.map(([finish, name]) => <button key={finish} type="button" aria-pressed={fabric.finish === finish}
                onClick={() => onChange({ ...fabric, finish })}>
                <span aria-hidden="true">{fabric.finish === finish && <Check size={16} strokeWidth={3} />}</span>{name}
            </button>)}
        </div>
        <h3>Плотность, г/м²</h3>
        <div className={styles.fabricButtons} role="group" aria-label="Плотность, г/м²">
            {([320, 400, 460] as const).map(weight => <button key={weight} type="button" aria-pressed={fabric.weight === weight}
                onClick={() => onChange({ ...fabric, weight })}>{weight}</button>)}
        </div>
        <h3>Состав</h3>
        <div className={styles.fabricButtons} role="group" aria-label="Состав">
            {([100, 80] as const).map(cotton => <button key={cotton} type="button" aria-pressed={fabric.cotton === cotton}
                onClick={() => onChange({ ...fabric, cotton })}>{cotton === 100 ? "100% хлопок" : "80% хлопок · 20% ПЭ"}</button>)}
        </div>
        <div className={styles.fabricRow}>
            <h3>Цвет</h3>
            <div className={styles.swatches} role="group" aria-label="Цвет">
                {fabricColors.map(({ color, name }) => <button key={name} type="button" aria-label={name} title={name}
                    aria-pressed={fabric.color === color} onClick={() => onChange({ ...fabric, color })}>
                    <span style={{ backgroundColor: color ?? "#252524" }} />
                </button>)}
            </div>
        </div>
        <div className={styles.fabricRow}>
            <h3>Фактура</h3>
            <div className={styles.fabricButtons} role="group" aria-label="Фактура">
                {[1, 0].map(relief => <button key={relief} type="button" aria-pressed={fabric.relief === relief}
                    onClick={() => onChange({ ...fabric, relief })}>{relief ? "Футер" : "Гладкая"}</button>)}
            </div>
        </div>
        <p>ПЭ — полиэстер. Выбор ткани не входит в заказ.</p>
    </section>;
}
