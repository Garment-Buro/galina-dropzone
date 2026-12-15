"use client";

import { CircleHelp } from "lucide-react";
import { AppIcon } from "./AppIcon";
import styles from "./AdaptiveHeader.module.css";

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
            <button type="button" disabled={!sizeLabel} className={styles.sizeButton} data-tour="size" onClick={onSizeClick}>
                <span>{sizeLabel || "Размер"}</span>
                <AppIcon name="size-filter" width={15} height={11} className={styles.sizeIcon} />
            </button>
        </header>
    );
}
