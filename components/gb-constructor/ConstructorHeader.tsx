"use client";

import { CircleHelp } from "lucide-react";
import { AppIcon } from "./AppIcon";
import styles from "./AdaptiveHeader.module.css";

export function ConstructorSizeButton({ label, className = "", ...props }: {
    label?: string;
    className?: string;
} & Omit<React.ComponentProps<"button">, "className" | "children">) {
    return (
        <button type="button" className={`${styles.sizeButton} ${className}`} {...props}>
            <span>{label || "Размер"}</span>
            <AppIcon name="size-filter" width={15} height={11} className={styles.sizeIcon} />
        </button>
    );
}

export function ConstructorHeader({ toHome, sizeLabel, onHelpClick, onSizeClick, onLogoClick }: {
    toHome: boolean;
    sizeLabel?: string;
    onHelpClick: () => void;
    onSizeClick: () => void;
    onLogoClick: () => void;
}) {
    return (
        <header className={`${styles.header} ${styles.constructor}`}>
            <button type="button" className={styles.brandButton} onClick={onLogoClick} aria-label={toHome ? "Ателье Коллаба, на главную" : "Ателье Коллаба, в партнёрский кабинет"}>
                Ателье Коллаба
            </button>
            <button type="button" onClick={onHelpClick} className={styles.helpButton} aria-label="Инструкция конструктора">
                <CircleHelp size={20} />
            </button>
            <ConstructorSizeButton label={sizeLabel} disabled={!sizeLabel} data-tour="size" onClick={onSizeClick} />
        </header>
    );
}
