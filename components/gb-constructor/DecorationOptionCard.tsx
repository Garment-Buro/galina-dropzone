"use client";

import Image from "next/image";

import { TEXT_FONTS } from "@/lib/gb-constructor/utils/textDecoration";
import type { HardwareVariant, TextDecoration } from "@/lib/gb-constructor/types";

import styles from './DecorationOptionCard.module.css';

type DecorationCardVariant = "rail" | "grid";

type DecorationOptionCardProps = {
    decoration: HardwareVariant;
    priceLabel: string;
    variant: DecorationCardVariant;
    captionsVisible?: boolean;
    onSelect: (decorationId: string) => void;
};

type UploadDecorationCardProps = {
    variant: DecorationCardVariant;
    captionsVisible?: boolean;
    onUpload: () => void;
};

const getCaptionTransition = (variant: DecorationCardVariant, captionsVisible: boolean) => (
    variant === "grid"
        ? ""
        : `transition-all duration-500 ease-out ${captionsVisible ? styles.captionVisible : styles.captionHidden}`
);

export function DecorationOptionCard({
    decoration,
    priceLabel,
    variant,
    captionsVisible = true,
    onSelect,
}: DecorationOptionCardProps) {
    const captionTransition = getCaptionTransition(variant, captionsVisible);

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
}

export function UploadDecorationCard({
    variant,
    captionsVisible = true,
    onUpload,
}: UploadDecorationCardProps) {
    const captionTransition = getCaptionTransition(variant, captionsVisible);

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

export function TextOptionCards({ variant, captionsVisible = true, onAdd }: {
    variant: DecorationCardVariant;
    captionsVisible?: boolean;
    onAdd: (fontId: TextDecoration["fontId"], editable: boolean) => void;
}) {
    const captionTransition = getCaptionTransition(variant, captionsVisible);
    return <>
        <button
            type="button"
            onClick={() => onAdd("manrope", true)}
            className={styles.card}
            aria-label="Добавить поле для текста покупателя"
            data-tour="customer"
        >
            <span className={`${styles.uploadPlus} ${styles.customerPlus}`}>+</span>
            <span className={`${styles.name} ${captionTransition}`}>Клиент</span>
        </button>
        {TEXT_FONTS.map(font => (
            <button type="button" className={styles.card} key={font.id} onClick={() => onAdd(font.id, false)}
                aria-label={`Добавить текст · ${font.label}`}>
                <span className={styles.fontSample} style={{ fontFamily: font.family, fontWeight: font.weight }}>Аа</span>
                <span className={`${styles.fontName} ${captionTransition}`}>{font.label}</span>
            </button>
        ))}
    </>;
}
