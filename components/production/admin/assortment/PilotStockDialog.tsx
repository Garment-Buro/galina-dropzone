"use client";

import { useState, type FormEvent } from "react";
import { useAssortmentResource } from "@/hooks/production/useAssortmentResource";
import { saveAssortment, uploadAssortmentMedia } from "@/lib/api/productionAssortment";
import { useFabricDirectory } from "@/hooks/production/useReferenceDirectory";
import { ProductEditorMedia } from "@/components/admin/ProductEditorMedia";
import { buyerColor, fabricMatchesColor } from "@/lib/gb-constructor/colors";
import { garmentColors } from "@/lib/contracts";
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
    const [fabricIds, setFabricIds] = useState<Record<string, number[]>>({});
    const [colorId, setColorId] = useState("");
    const [front, setFront] = useState<string | null>(null);
    const [back, setBack] = useState<string | null>(null);
    const [newStock, setNewStock] = useState<Record<string, string>>({});
    const [uploading, setUploading] = useState(false);
    const busy = saving || uploading;
    const product = source.data;
    const fabrics = useFabricDirectory({ limit: 50 });
    const newColor = garmentColors.find(color => color.id === colorId);
    const colors = [...new Set(product?.variants.map(row => row.color).filter((color): color is string => Boolean(color)))];
    const sizes = [...new Set(product?.variants.map(row => row.size).filter((size): size is string => Boolean(size)))];
    const otherColors = garmentColors.filter(color => !product?.variants.some(row => buyerColor(row.color_hex) === color.id));

    async function upload([file]: File[]) {
        setUploading(true);
        try {
            const result = await uploadAssortmentMedia(file, "public");
            if (!result.url) throw new Error("Сервер не вернул адрес фото.");
            return [result.url];
        } finally {
            setUploading(false);
        }
    }

    function selected(color: string) {
        return fabricIds[color] ?? product?.constructor_fabrics?.find(row => row.color === color)?.ids ?? [];
    }

    function materials(color: string) {
        const ids = selected(color);
        const choices = fabrics.items.filter(row => row.is_active && fabricMatchesColor(row, color));
        function toggle(id: number) {
            setFabricIds({ ...fabricIds, [color]: ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id] });
        }
        return <details className={stockStyles.tissues}>
            <summary>Ткани для конструктора · {ids.length || "основная ткань"}</summary>
            {choices.map(row => <label key={row.id}>
                <input type="checkbox" checked={ids.includes(row.id)} onChange={() => toggle(row.id)} />
                {row.name} · {row.code} · {row.color_name}
            </label>)}
            {ids.filter(id => !choices.some(row => row.id === id)).map(id => (
                <button key={id} type="button" onClick={() => toggle(id)}>Убрать ткань №{id}</button>
            ))}
            {!choices.length && !fabrics.loading && !fabrics.message && <p>Добавьте ткань нужного цвета в «Ассортимент».</p>}
            {fabrics.message && <button type="button" onClick={() => void fabrics.retry()}>{fabrics.message} Повторить</button>}
            {fabrics.hasMore && <button type="button" disabled={fabrics.loadingMore}
                onClick={() => void fabrics.loadMore()}>Ещё ткани</button>}
        </details>;
    }
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!product || busy || source.loading) return;
        if (newColor && (!front || !back)) {
            setError("Загрузите фото спереди и сзади.");
            return;
        }
        setSaving(true);
        setError("");
        try {
            await saveAssortment(`products/${product.id}/stock`, "PUT", {
                expected_version: product.version,
                constructor_fabrics: [...colors, ...(newColor ? [newColor.name] : [])].map(color => ({ color, ids: selected(color) })),
                new_color: newColor && {
                    color: newColor.id, front, back,
                    sizes: sizes.map(size => ({ size, stock_quantity: Number(newStock[size] ?? 0) })),
                },
                variants: product.variants.map(row => ({ id: row.id, stock_quantity: Number(values[row.id] ?? row.stock_quantity) })),
            });
            onSaved();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Не удалось обновить остатки.");
            setSaving(false);
        }
    };
    return (
        <AssortmentDialog title={product?.title ?? "Остатки основы"} onClose={onClose} closeDisabled={busy}
            description="Укажите общий размер партии по каждому размеру. Оплаченные и зарезервированные вещи вычитаются автоматически.">
            {source.loading ? <p role="status">Проверяем остатки…</p> : product && !source.error && (
                <form onSubmit={submit}>
                    {colors.map(color => <fieldset disabled={busy} key={color} className={styles.formSection}>
                        <legend>{color}</legend>
                        <div className={stockStyles.grid}>
                            <span>Размер</span><span>В партии</span><span>В заказах</span><span>Свободно</span>
                            {product.variants.filter(row => row.color === color).map(row => {
                                const value = values[row.id] ?? String(row.stock_quantity);
                                return <div key={row.id} className={stockStyles.row}>
                                    <label htmlFor={`stock-${row.id}`}>{row.size}</label>
                                    <input id={`stock-${row.id}`} type="number" step={1} min={row.reserved_quantity} max={100000000}
                                        required disabled={busy} value={value}
                                        onChange={event => setValues({ ...values, [row.id]: event.target.value })} />
                                    <span>{row.reserved_quantity}</span>
                                    <output>{Math.max(0, Number(value) - row.reserved_quantity)}</output>
                                </div>;
                            })}
                        </div>
                        {materials(color)}
                    </fieldset>)}
                    {otherColors.length > 0 && <fieldset disabled={busy} className={styles.formSection}>
                        <legend>Новый цвет</legend>
                        <label>Цвет основы
                            <select value={colorId} onChange={event => {
                                setColorId(event.target.value);
                                setNewStock({});
                                setFront(null);
                                setBack(null);
                            }}>
                                <option value="">Не добавлять</option>
                                {otherColors.map(color => <option key={color.id} value={color.id}>{color.name}</option>)}
                            </select>
                        </label>
                        {newColor && <>
                            <p className={styles.muted}>Загрузите два квадратных фото изделия на белом фоне в том же масштабе, что и у исходной основы. После сохранения фото станут общедоступны.</p>
                            <div className={styles.formGrid} key={colorId}>
                                <ProductEditorMedia label="Фото спереди" value={front} onChange={setFront} upload={upload} />
                                <ProductEditorMedia label="Фото сзади" value={back} onChange={setBack} upload={upload} />
                            </div>
                            <div className={stockStyles.sizes}>
                                {sizes.map(size => <label key={size}>{size}
                                    <input type="number" step={1} min={0} max={100000000} required
                                        value={newStock[size] ?? "0"}
                                        onChange={event => setNewStock({ ...newStock, [size]: event.target.value })} />
                                </label>)}
                            </div>
                            {materials(newColor.name)}
                        </>}
                    </fieldset>}
                    <p className={styles.muted}>Цвета, ткани и остатки изменятся в конструкторе после сохранения. Партия общая для всех тканей одного цвета и размера.</p>
                    <div className={styles.editorActions}>
                        <button type="button" onClick={onClose} disabled={busy}>Отмена</button>
                        <button type="submit" className={styles.primaryButton} disabled={busy}>{saving ? "Сохраняем…" : "Сохранить остатки"}</button>
                    </div>
                </form>
            )}
            {(source.error || error) && <>
                <p role="alert" className={styles.error}>{source.error || error}</p>
                <button type="button" onClick={() => { setError(""); setValues({}); setFabricIds({}); setColorId(""); source.reload(); }}>Загрузить актуальные остатки</button>
            </>}
        </AssortmentDialog>
    );
}
