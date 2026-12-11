"use client";

import Image from "next/image";
import type { CSSProperties } from "react";

import { CONSTRUCTOR_OVERLAY_VIEWPORT_STYLE } from "@/lib/gb-constructor/constants";

import styles from './ConstructorInstructionOverlay.module.css';

type ConstructorInstructionOverlayProps = {
    top: number;
    right: number;
    onDismiss: () => void;
};

export function ConstructorInstructionOverlay({ top, right, onDismiss }: ConstructorInstructionOverlayProps) {
    return (
        <button
            type="button"
            aria-label="Закрыть инструкцию конструктора"
            onClick={onDismiss}
            className={`${styles.overlay} viewportOverlayRoot`}
            style={{
                ...CONSTRUCTOR_OVERLAY_VIEWPORT_STYLE,
                "--instruction-top": `${top}px`,
                "--instruction-right": `${right}px`,
            } as CSSProperties}
        >
            <Image
                src="/gb-constructor/instuction.webp"
                alt=""
                aria-hidden="true"
                width={265}
                height={150}
                priority
                unoptimized
                className={styles.instruction}
            />
        </button>
    );
}
