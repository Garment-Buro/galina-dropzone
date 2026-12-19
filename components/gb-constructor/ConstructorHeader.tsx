"use client";

import { AppIcon } from "./AppIcon";
import styles from "./AdaptiveHeader.module.css";

export function ConstructorHeader({ toHome, sizeLabel, onSizeClick, onLogoClick }: {
    toHome: boolean;
    sizeLabel: string;
    onSizeClick?: () => void;
    onLogoClick: () => void;
}) {
    return (
        <header className={`${styles.header} ${styles.constructor}`}>
            <button type="button" className={styles.brandButton} onClick={onLogoClick} aria-label={toHome ? "Ателье Коллаба, на главную" : "Ателье Коллаба, в партнёрский кабинет"}>
                Ателье Коллаба
            </button>
            {onSizeClick ? <button type="button" className={styles.sizeButton} data-tour="size" onClick={onSizeClick}>
                <span>{sizeLabel}</span>
                <AppIcon name="size-filter" width={15} height={11} className={styles.sizeIcon} />
            </button> : <span className={styles.modelLabel}>{sizeLabel}</span>}
        </header>
    );
}
