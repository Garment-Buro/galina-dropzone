"use client";

import { useEffect, useRef } from "react";
import { Popup } from "@/components/gb-constructor/Popup";

import styles from './ConstructorFlowPopup.module.css';

type ConstructorExitPopupProps = {
    isOpen: boolean;
    toHome: boolean;
    onClose: () => void;
    onLeave: () => void;
    onSave: () => void;
};

const CONSTRUCTOR_POPUP_VIEWPORT_STYLE = {
    position: "fixed",
    inset: 0,
    width: "100%",
} as const;

const ExitPopupButtons = ({ children }: { children: React.ReactNode }) => (
    <div className={styles.buttons}>
        {children}
    </div>
);

const EXIT_POPUP_BUTTON_BASE_CLASS = styles.popupButton;

const ExitPopupButton = ({
    children,
    onClick,
    disabled = false,
}: {
    children: React.ReactNode;
    onClick: () => void;
    disabled?: boolean;
}) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`${styles.secondaryButton} ${EXIT_POPUP_BUTTON_BASE_CLASS}`}
    >
        {children}
    </button>
);

export function ConstructorExitPopup({ isOpen, toHome, onClose, onLeave, onSave }: ConstructorExitPopupProps) {
    const leaveFrame = useRef<number | null>(null);

    useEffect(() => () => {
        if (leaveFrame.current !== null) cancelAnimationFrame(leaveFrame.current);
    }, []);

    function confirmLeave() {
        if (leaveFrame.current !== null) return;
        onClose();
        // Let Safari paint the top edge without the fixed backdrop and body lock
        // for one frame before the router replaces the page.
        leaveFrame.current = requestAnimationFrame(() => {
            leaveFrame.current = requestAnimationFrame(() => {
                leaveFrame.current = null;
                onLeave();
            });
        });
    }

    if (!isOpen) return null;

    return (
        <Popup
            onClose={onClose}
            showClose={false}
            maxWidth={330}
            panelClassName={styles.panel}
            viewportStyle={CONSTRUCTOR_POPUP_VIEWPORT_STYLE}
            backdropClassName={styles.backdrop}
        >
            <div className={styles.exitContent}>
                <p className={styles.question}>
                    Вы уверены, что хотите выйти?
                </p>
                <p className={styles.consequence}>
                    После выхода внесенные изменения<br />
                    не будут сохранены
                </p>
                <p className={styles.prompt}>
                    Сохранить в личном кабинете?
                </p>
                <ExitPopupButtons>
                    <ExitPopupButton onClick={confirmLeave}>{toHome ? "НА ГЛАВНУЮ" : "В КАБИНЕТ"}</ExitPopupButton>
                    <ExitPopupButton onClick={onSave}>СОХРАНИТЬ</ExitPopupButton>
                </ExitPopupButtons>
            </div>
        </Popup>
    );
}
