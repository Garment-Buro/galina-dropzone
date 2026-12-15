"use client";

import { useState, type FormEvent } from "react";
import { useAssortmentResource } from "@/hooks/production/useAssortmentResource";
import { saveAssortment } from "@/lib/api/productionAssortment";
import type { ProductDetail } from "@/lib/production/assortmentTypes";
import { AssortmentDialog } from "./AssortmentDialog";
import styles from "../ProductionAdmin.module.css";
import stockStyles from "./PilotStockDialog.module.css";

type Props = { id: number; onClose: () => void; onSaved: () => void };

export function PilotStockDialog({ id, onClose, onSaved }: Props) {
    const source = useAssortmentResource<ProductDetail>(`products/${id}`);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [values, setValues] = useState<Record<number, string>>({});
    const product = source.data;
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!product || saving || source.loading) return;
        setSaving(true);
        setError("");
        try {
            await saveAssortment(`products/${product.id}/stock`, "PUT", {
                expected_version: product.version,
                variants: product.variants.map(row => ({ id: row.id, stock_quantity: Number(values[row.id] ?? row.stock_quantity) })),
            });
            onSaved();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Не удалось обновить остатки.");
            setSaving(false);
        }
    };
    return (
        <AssortmentDialog title={product?.title ?? "Остатки основы"} onClose={onClose} closeDisabled={saving}
            description="Укажите общий размер партии по каждому размеру. Оплаченные и зарезервированные вещи вычитаются автоматически.">
            {source.loading ? <p role="status">Проверяем остатки…</p> : product && !source.error && (
                <form onSubmit={submit}>
                    <div className={stockStyles.grid}>
                        <span>Размер</span><span>В партии</span><span>В заказах</span><span>Свободно</span>
                        {product.variants.map(row => {
                            const value = values[row.id] ?? String(row.stock_quantity);
                            return <div key={row.id} className={stockStyles.row}>
                                <label htmlFor={`stock-${row.id}`}>{row.size}</label>
                                <input id={`stock-${row.id}`} type="number" step={1} min={row.reserved_quantity} max={100000000}
                                    required disabled={saving} value={value}
                                    onChange={event => setValues({ ...values, [row.id]: event.target.value })} />
                                <span>{row.reserved_quantity}</span>
                                <output>{Math.max(0, Number(value) - row.reserved_quantity)}</output>
                            </div>;
                        })}
                    </div>
                    <p className={styles.muted}>Остатки изменятся на витрине после сохранения.</p>
                    <div className={styles.editorActions}>
                        <button type="button" onClick={onClose} disabled={saving}>Отмена</button>
                        <button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Сохраняем…" : "Сохранить остатки"}</button>
                    </div>
                </form>
            )}
            {(source.error || error) && <>
                <p role="alert" className={styles.error}>{source.error || error}</p>
                <button type="button" onClick={() => { setError(""); setValues({}); source.reload(); }}>Загрузить актуальные остатки</button>
            </>}
        </AssortmentDialog>
    );
}
