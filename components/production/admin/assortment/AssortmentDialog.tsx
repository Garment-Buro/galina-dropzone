'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import {
    PiArrowClockwise,
    PiCheckCircle,
    PiFile,
    PiWarningCircle,
} from 'react-icons/pi';
import styles from '../ProductionAdmin.module.css';

export type FileUploadStatusValue = {
    state: 'idle' | 'uploading' | 'success' | 'error';
    fileName?: string;
    message?: string;
};

export const idleFileUploadStatus: FileUploadStatusValue = { state: 'idle' };

export function FileUploadStatus({
    value,
}: {
    value: FileUploadStatusValue;
}) {
    const content = {
        idle: {
            icon: PiFile,
            text: value.message ?? 'Файл не выбран',
        },
        uploading: {
            icon: PiArrowClockwise,
            text: value.fileName
                ? `Загружаем ${value.fileName}`
                : 'Загружаем файл',
        },
        success: {
            icon: PiCheckCircle,
            text: value.fileName
                ? `${value.fileName} загружен`
                : value.message ?? 'Файл загружен',
        },
        error: {
            icon: PiWarningCircle,
            text: value.message ?? 'Не удалось загрузить файл',
        },
    }[value.state];
    const Icon = content.icon;
    return (
        <p
            className={styles.uploadStatus}
            data-state={value.state}
            role={value.state === 'error' ? 'alert' : 'status'}
            aria-live="polite"
        >
            <Icon aria-hidden />
            <span>{content.text}</span>
        </p>
    );
}

export function AssortmentDialog({
    title,
    description,
    headerActions,
    onClose,
    closeDisabled = false,
    children,
}: {
    title: string;
    description?: ReactNode;
    headerActions?: ReactNode;
    onClose: () => void;
    closeDisabled?: boolean;
    children: ReactNode;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => { dialog.current?.showModal(); }, []);
    return (
        <dialog ref={dialog} className={styles.modalBackdrop} aria-labelledby="assortment-dialog-title"
            style={{ width: "100%", height: "100dvh", maxWidth: "none", maxHeight: "none", margin: 0 }}
            onCancel={event => { event.preventDefault(); if (!closeDisabled) onClose(); }}>
            <section
                className={styles.assortmentDialog}
            >
                <header className={styles.dialogHeading}>
                    <div>
                        <h2 id="assortment-dialog-title">{title}</h2>
                        {description && (
                            <p className={styles.modalDescription}>
                                {description}
                            </p>
                        )}
                    </div>
                    <div className={styles.dialogHeaderActions}>
                        {headerActions}
                        <button type="button" onClick={onClose} disabled={closeDisabled}>
                            Закрыть
                        </button>
                    </div>
                </header>
                <div className={styles.assortmentDialogBody}>{children}</div>
            </section>
        </dialog>
    );
}

export function AssortmentFeedback({
    loading,
    error,
    empty,
}: {
    loading: boolean;
    error: string;
    empty: boolean;
}) {
    if (error)
        return (
            <p className={styles.error} role="alert">
                {error}
            </p>
        );
    if (loading)
        return (
            <div className={styles.assortmentSkeleton} role="status">
                <span />
                <span />
                <span />
                <span className={styles.srOnly}>Загружаем данные</span>
            </div>
        );
    if (empty)
        return (
            <div className={styles.empty}>
                <h3>Пока нет записей</h3>
                <p>Добавьте первую запись, чтобы настроить этот раздел.</p>
            </div>
        );
    return null;
}

export const numberOrNull = (value: FormDataEntryValue | null) => {
    const normalized = String(value ?? '').trim();
    return normalized ? Number(normalized) : null;
};

export const textOrNull = (value: FormDataEntryValue | null) => {
    const normalized = String(value ?? '').trim();
    return normalized || null;
};
