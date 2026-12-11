"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AppIcon } from "./AppIcon";
import { ConstructorInstructionOverlay } from "./ConstructorInstructionOverlay";
import styles from "./AdaptiveHeader.module.css";

type SizeButtonPosition = { top: number; left: number; width: number; bottom: number; rightInset: number };

export function ConstructorHeader({ sizeLabel, onSizeClick, onLogoClick, showInstruction, portalTarget, onDismissInstruction }: {
    sizeLabel: string;
    onSizeClick: () => void;
    onLogoClick: () => void;
    showInstruction: boolean;
    portalTarget: HTMLElement | null;
    onDismissInstruction: () => void;
}) {
    const size = useRef<HTMLButtonElement>(null);
    const [position, setPosition] = useState<SizeButtonPosition>();
    useLayoutEffect(() => {
        const trigger = size.current;
        if (!showInstruction || !portalTarget || !trigger) return;

        const measure = () => {
            const { top, left, width, bottom, right } = trigger.getBoundingClientRect();
            setPosition({ top, left, width, bottom, rightInset: window.innerWidth - right });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(trigger);
        if (trigger.parentElement) observer.observe(trigger.parentElement);
        window.addEventListener("resize", measure);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", measure);
        };
    }, [showInstruction, portalTarget]);
    const elevated = showInstruction && portalTarget && position;
    const label = <><span>{sizeLabel}</span><AppIcon name="size-filter" width={15} height={11} className={styles.sizeIcon} /></>;

    return (
        <header className={`${styles.header} ${styles.constructor}`}>
            <button type="button" className={styles.brandButton} onClick={onLogoClick} aria-label="Ателье Коллаба, в партнёрский кабинет">
                Ателье Коллаба
            </button>
            <button type="button" className={styles.sizeButton} ref={size} onClick={onSizeClick} style={elevated ? { visibility: "hidden" } : undefined}>
                {label}
            </button>
            {elevated && portalTarget && createPortal(
                <>
                    <ConstructorInstructionOverlay
                        top={elevated.bottom + 12}
                        right={elevated.rightInset}
                        onDismiss={onDismissInstruction}
                    />
                    <button type="button" className={`${styles.sizeButton} ${styles.sizeButtonElevated}`} onClick={onSizeClick}
                        style={{ top: elevated.top, left: elevated.left, width: elevated.width }}>
                        {label}
                    </button>
                </>,
                portalTarget,
            )}
        </header>
    );
}
