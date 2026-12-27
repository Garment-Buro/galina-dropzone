"use client";

import { TextColor } from "@/components/gb-constructor/TextColor";

import { memo } from "react";
import Image from "next/image";
import { Plus } from "lucide-react";

import { TEXT_FONTS } from "@/lib/gb-constructor/utils/textDecoration";
import type { HardwareVariant, TextDecoration } from "@/lib/gb-constructor/types";

import styles from './DecorationOptionCard.module.css';

type DecorationOptionCardProps = {
    decoration: HardwareVariant;
    priceLabel: string;
    captionsVisible?: boolean;
    onSelect: (decorationId: string) => void;
};

type UploadDecorationCardProps = {
    captionsVisible?: boolean;
    onUpload: () => void;
};

export const getCaptionTransition = (captionsVisible: boolean) => (
    `transition-[opacity,translate] duration-500 ease-out motion-reduce:duration-0 ${captionsVisible ? styles.captionVisible : styles.captionHidden}`
);

export const DecorationOptionCard = memo(function DecorationOptionCard({
    decoration,
    priceLabel,
    captionsVisible = true,
    onSelect,
}: DecorationOptionCardProps) {
    const captionTransition = getCaptionTransition(captionsVisible);

    return (
        <button
            type="button"
            onClick={() => onSelect(decoration.id)}
            className={styles.card}
        >
            <span className={styles.preview}>
                <Image
                    src={decoration.src}
                    alt={decoration.name}
                    width={50}
                    height={50}
                    unoptimized
                    className={styles.previewImage}
                />
            </span>
            <span
                className={`${styles.name} ${captionTransition}`}
                title={decoration.name}
            >
                {decoration.name}
            </span>
            <span className={`${styles.price} ${captionTransition}`}>
                {priceLabel}
            </span>
        </button>
    );
});

export function UploadDecorationCard({
    captionsVisible = true,
    onUpload,
}: UploadDecorationCardProps) {
    const captionTransition = getCaptionTransition(captionsVisible);

    return (
        <button
            type="button"
            onClick={onUpload}
            className={styles.card}
            aria-label="Загрузить свое украшение"
        >
            <span className={styles.uploadPlus}>
                +
            </span>
            <span className={`${styles.name} ${captionTransition}`}>
                добавить
            </span>
            <span className={`${styles.price} ${captionTransition}`}>
                &nbsp;
            </span>
        </button>
    );
}

export function TextActions({ allowCustomerField, onAdd }: {
    allowCustomerField: boolean;
    onAdd: (editable: boolean) => void;
}) {
    return <div className={styles.actions} data-tour="fonts">
        {allowCustomerField && <button type="button" className={`${styles.uploadPlus} ${styles.customerPlus}`} data-tour="customer"
            onClick={() => onAdd(true)}>
            <Plus aria-hidden />Поле для клиентов
        </button>}
        <button type="button" className={styles.uploadPlus} onClick={() => onAdd(false)}>
            <Plus aria-hidden />Добавить текст
        </button>
    </div>;
}

export function TextColorCard({ color, captionsVisible, onChange }: {
    color: string;
    captionsVisible: boolean;
    onChange: (color: string) => void;
}) {
    return <TextColor label="Изменить цвет текста" color={color} onChange={onChange}
        captionClass={`${styles.name} ${getCaptionTransition(captionsVisible)}`} />;
}

export function FontCards({ fontId, captionsVisible, onSelect }: {
    fontId: TextDecoration["fontId"];
    captionsVisible: boolean;
    onSelect: (id: TextDecoration["fontId"]) => void;
}) {
    return TEXT_FONTS.map(font => (
        <button type="button" className={styles.card} key={font.id} onClick={() => onSelect(font.id)}
            aria-label={font.label} aria-pressed={fontId === font.id}>
            <span className={styles.fontSample} style={{ fontFamily: font.family, fontWeight: font.weight }}>Аа</span>
            <span className={`${styles.fontName} ${getCaptionTransition(captionsVisible)}`}>{font.label}</span>
        </button>
    ));
}
