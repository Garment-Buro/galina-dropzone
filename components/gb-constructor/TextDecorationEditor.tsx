'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import type { TextDecoration, UploadedImage } from '@/lib/gb-constructor/types';
import { renderTextDecoration } from '@/lib/gb-constructor/utils/textDecoration';
import styles from './TextDecorationEditor.module.css';

type Props = {
    initialValue: TextDecoration;
    onClose: () => void;
    onSave: (result: UploadedImage & { text: TextDecoration }) => void;
};

export function TextDecorationEditor({ initialValue, onClose, onSave }: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [value, setValue] = useState(initialValue);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    useLayoutEffect(() => {
        const dialog = dialogRef.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    const save = async () => {
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            onSave(await renderTextDecoration(value));
            onClose();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Не удалось сохранить текст.');
            setBusy(false);
        }
    };

    return (
        <dialog ref={dialogRef} className={styles.dialog} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} aria-labelledby="text-editor-title">
            <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
                <header className={styles.header}>
                    <h2 id="text-editor-title">{value.editable ? 'Текст покупателя' : 'Изменить текст'}</h2>
                    <button type="button" onClick={onClose} disabled={busy} aria-label="Закрыть редактор текста">×</button>
                </header>
                {value.editable ? (
                    <>
                        <p className={styles.note}>Покупатель заменит пример своей надписью в одну строку. Шрифт, цвет и положение задаёте вы.</p>
                        <div className={styles.fields}>
                            <label>Пример надписи<input autoFocus type="text" maxLength={48} value={value.content}
                                onChange={event => setValue({ ...value, content: event.target.value })} required /></label>
                            <label>Лимит знаков<input type="number" min={1} max={48} value={value.maxLength || ''}
                                onChange={event => setValue({ ...value, maxLength: Number(event.target.value) })} required /></label>
                        </div>
                    </>
                ) : <label>Текст<textarea autoFocus maxLength={200} rows={3} value={value.content} onChange={(event) => setValue({ ...value, content: event.target.value })} placeholder="Ваша надпись" required /></label>}
                <div className={styles.controls}>
                    <label>Цвет<input type="color" value={value.color} onInput={(event) => setValue({ ...value, color: event.currentTarget.value })} onChange={(event) => setValue({ ...value, color: event.target.value })} /></label>
                    <div className={styles.swatches} aria-label="Цвет надписи">
                        {[['#ff792e', 'Оранжевый'], ['#181818', 'Чёрный'], ['#ffffff', 'Белый'], ['#b62929', 'Красный'], ['#033d64', 'Синий']].map(([color, name]) => (
                            <button key={color} type="button" aria-label={name} aria-pressed={value.color === color} onClick={() => setValue({ ...value, color })} style={{ background: color }} />
                        ))}
                    </div>
                </div>
                <p className={styles.note}>{value.editable ? 'До 48 знаков. ' : 'До 6 строк. '}Выделите надпись на вещи, чтобы изменить её размер или повернуть двумя пальцами.</p>
                {error && <p role="alert">{error}</p>}
                <button className={styles.save} type="submit" disabled={busy || !value.content.trim()}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
            </form>
        </dialog>
    );
}
