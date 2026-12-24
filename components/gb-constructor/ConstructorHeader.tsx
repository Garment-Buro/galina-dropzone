"use client";

import { Popover } from "@base-ui/react/popover";
import { ChevronDown, ChevronLeft, Scan, Plus } from "lucide-react";
import { AppIcon } from "./AppIcon";
import styles from "./AdaptiveHeader.module.css";

export function ConstructorHeader({ toHome, sizeLabel, onSizeClick, onLogoClick, sizes, onPickSize, onBack, sizeDisabled }: {
    toHome: boolean;
    sizeLabel: string;
    sizeDisabled?: boolean;
    sizes?: { size: string; stock: number }[];
    onPickSize?: (size: string) => void;
    onSizeClick?: () => void;
    onLogoClick: () => void;
    onBack?: () => void;
}) {
    return (
        <header data-industrial={sizes ? true : undefined} className={`${styles.header} ${styles.constructor}`}>
            <button type="button" className={styles.brandButton} onClick={onBack ?? onLogoClick}
                aria-label={onBack ? "Назад к конструктору" : toHome ? "Ателье Коллаба, на главную" : "Ателье Коллаба, в партнёрский кабинет"}>
                {onBack ? <ChevronLeft size={22} /> : sizes && <span className={styles.mark} aria-hidden="true"><Scan size={23} /><Plus size={13} /></span>}
                Ателье Коллаба
            </button>
            {sizeDisabled ? null : sizes ? <Popover.Root>
                <Popover.Trigger className={styles.sizeButton} aria-label={`Выбрать размер. Сейчас ${sizeLabel}`}>
                    {sizeLabel}<ChevronDown size={15} />
                </Popover.Trigger>
                <Popover.Portal>
                    <Popover.Positioner align="end" sideOffset={7} collisionPadding={9} className={styles.picker}>
                        <Popover.Popup>
                            <Popover.Title>Размер худи</Popover.Title>
                            <div>{sizes.map(({ size, stock }) => <Popover.Close key={size} disabled={stock <= 0}
                                aria-pressed={size === sizeLabel} onClick={() => onPickSize?.(size)}>{size}</Popover.Close>)}</div>
                        </Popover.Popup>
                    </Popover.Positioner>
                </Popover.Portal>
            </Popover.Root> : onSizeClick ? <button type="button" className={styles.sizeButton} data-tour="size" onClick={onSizeClick}>
                <span>{sizeLabel}</span>
                <AppIcon name="size-filter" width={15} height={11} className={styles.sizeIcon} />
            </button> : <span className={styles.modelLabel}>{sizeLabel}</span>}
        </header>
    );
}
