"use client";

import { ArrowLeft, Pencil, X } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ConstructorPageController } from "@/hooks/gb-constructor/useConstructorPageController";
import { checkoutRequest } from "@/lib/api";
import { startSample } from "@/lib/cart";
import { routes } from "@/lib/contracts";
import { errorMessage } from "@/lib/gb-constructor/transport";
import { formatCm } from "@/lib/gb-constructor/utils/constructor";
import { authorSamplePrice, type PartnerRelease, type PublicationSettings, type ReleaseAction } from "@/lib/partner-release";
import { formatMoney } from "@/lib/utils";
import styles from "./PublicationPanel.module.css";

const labels = { name: "Название", edition: "Тираж", description: "Описание", price: "Цена" };
type Field = keyof typeof labels;

function EditField({ field, settings, cost, close, save }: {
    field: Field | "publish"; settings: PublicationSettings; cost: number;
    close: () => void; save: (settings: PublicationSettings) => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const [value, setValue] = useState(field === "publish" ? "" : String(settings[field]));
    useLayoutEffect(() => {
        const node = ref.current!;
        const viewport = window.visualViewport;
        const center = () => {
            if (!viewport || viewport.scale !== 1) return;
            node.style.setProperty("--visible-height", viewport.height + "px");
            node.style.setProperty("--visible-top", viewport.offsetTop + "px");
        };
        center();
        node.showModal();
        node.querySelector<HTMLInputElement | HTMLTextAreaElement>("input,textarea")?.focus({ preventScroll: true });
        viewport?.addEventListener("resize", center);
        viewport?.addEventListener("scroll", center);
        return () => {
            viewport?.removeEventListener("resize", center);
            viewport?.removeEventListener("scroll", center);
            node.close();
        };
    }, []);
    const number = field === "price" || field === "edition";
    const title = field === "publish" ? "Опубликовать вещь?" : labels[field];
    return <dialog ref={ref} aria-label={title} onCancel={close} className={styles.dialog}>
        <form onSubmit={event => {
            event.preventDefault();
            if (field === "name" && !value.trim()) return;
            save(field === "publish" ? settings : { ...settings, [field]: number ? Number(value) : value.trim() });
        }}>
            <div className={styles.heading}>
                <h2>{title}</h2><button type="button" aria-label="Закрыть" onClick={close}><X size={18}/></button>
            </div>
            {field === "publish" ? <p>Покупатели смогут открыть вещь по ссылке. Изменить макет и условия продажи после публикации нельзя.</p>
                : field === "description" ? <textarea aria-label={title} value={value} rows={6} placeholder="Расскажите о вещи, посадке и деталях" maxLength={1000}
                    onChange={event => setValue(event.target.value)} />
                : <input aria-label={title} type={number ? "number" : "text"} inputMode={number ? "numeric" : "text"}
                    value={value} onChange={event => setValue(event.target.value)} maxLength={80}
                    min={field === "price" ? cost : 1} max={field === "price" ? 1000000 : 10000} required />}
            {field === "price" && <p>Производство и сервис · {formatMoney(cost)}. Разница между ценой и этой суммой — ваш заработок.</p>}
            {field === "edition" && <p>Максимальное число вещей для продажи. Доступность каждого размера зависит от остатков основы.</p>}
            <button type="submit" className={styles.primary} disabled={field === "name" && !value.trim()}>
                {field === "publish" ? "Подтвердить публикацию" : "Сохранить"}
            </button>
        </form>
    </dialog>;
}

export function PublicationPanel({ controller: c, saveTrigger }: {
    controller: ConstructorPageController; saveTrigger: RefObject<HTMLButtonElement | null>;
}) {
    const endpoint = c.item && "partner/items/" + encodeURIComponent(c.item.id);
    const [release, setRelease] = useState<PartnerRelease>();
    const [settings, setSettings] = useState<PublicationSettings>(() => c.guestSettings
        ? { ...c.guestSettings, price: Math.max(c.guestSettings.price, c.totalPrice) }
        : { name: c.item?.name || c.product!.title, description: "",
            edition: Math.min(10000, Math.max(1, c.product!.stock_quantity)), price: c.totalPrice });
    const [field, setField] = useState<Field | "publish">();
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [details, setDetails] = useState(false);
    const [retry, setRetry] = useState(0);
    const cost = release?.cost ?? c.totalPrice;
    const sample = release?.sample;
    const ready = sample?.decision !== "changes" && release?.profileComplete && !release.issue;
    const loading = Boolean(endpoint) && !release;
    const locked = busy || loading;
    const resumeAction = useRef<"save" | "order" | "back" | undefined>(undefined);
    const heading = useRef<HTMLHeadingElement>(null);

    useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, [details]);
    useEffect(() => {
        if (!endpoint || !c.revision) return;
        const operation = new AbortController();
        const signal = operation.signal;
        setError("");
        checkoutRequest<PartnerRelease>(endpoint, undefined, "GET", signal).then(result => {
            if (signal.aborted) return;
            if (result.revision !== c.revision || result.published) throw new Error("Вещь изменилась. Откройте свежую версию в кабинете.");
            setRelease(result);
            setSettings(previous => result.settings ?? {
                ...previous, name: result.product.name, price: result.cost ?? result.product.price,
            });
        }).catch(reason => { if (!signal.aborted) setError(errorMessage(reason)); });
        return () => operation.abort();
    }, [endpoint, c.revision, retry]);

    // A guest can configure the item before signing in. Continue the same
    // action only once the server has returned the newly owned revision.
    const continueAfterLogin = useEffectEvent(() => {
        if (!release || !resumeAction.current) return;
        const action = resumeAction.current;
        resumeAction.current = undefined;
        void apply(settings, action);
    });
    useEffect(() => { continueAfterLogin(); }, [release]);

    async function apply(next: PublicationSettings, action: "save" | "order" | "publish" | "back" | "card") {
        if (locked) return;
        setField(undefined);
        setError("");
        if (!endpoint || !release) {
            setSettings(next);
            resumeAction.current = action === "order" || action === "back" ? action : "save";
            await c.handleSaveDraft();
            return;
        }
        setBusy(true);
        try {
            const update = (input: ReleaseAction) => checkoutRequest<PartnerRelease>(endpoint, input);
            const unchanged = release.settings && next === settings;
            const result = unchanged ? release : await update({ action: "settings", revision: release.revision, ...next });
            setRelease(result);
            setSettings(result.settings!);
            c.updateName(result.product.name);
            if (action === "publish") await update({ action: "publish", revision: result.revision });
            if (action === "publish" || action === "card") c.goTo(routes.partnerItem(result.id));
            if (action === "back") c.closePublication();
            if (action === "order") {
                if (result.issue || result.sample) throw new Error(result.issue || "Образец уже заказан.");
                const { product } = result;
                c.goTo(startSample(result.sampleSelection, {
                    sampleItemId: result.id, name: "Образец · " + product.name, price: result.samplePrice!, image: product.image, color: product.color,
                    inscription: product.textFields?.map(option => option.example).join(" · ") || product.inscription,
                }));
            }
        } catch (reason) {
            setError(errorMessage(reason));
        } finally {
            setBusy(false);
        }
    }

    function edit(key: Field) {
        const value = settings[key];
        return <button type="button" aria-label={labels[key] + (value ? " · " + value : "")} className={styles.edit} data-field={key}
            onClick={() => setField(key)} disabled={locked}>
            <span>{labels[key]}</span>
            <strong>{key === "price" ? formatMoney(settings.price) : value || "Добавить описание"}</strong>
            <Pencil size={14} aria-hidden />
        </button>;
    }
    const back = () => {
        if (details) setDetails(false);
        else c.closePublication();
    };
    return <div className={styles.panel} aria-busy={locked}>
        <div className={styles.heading}>
            <button type="button" aria-label={details ? "К настройкам" : "К макету"} disabled={busy} onClick={back}><ArrowLeft size={18}/></button>
            <h2 tabIndex={-1} ref={heading}>{details ? "Детали" : "Настройки публикации"}</h2>
            <button ref={saveTrigger} type="button" disabled={locked} onClick={() => void apply(settings, "back")}>Сохранить</button>
        </div>
        <div className={styles.body}>
            {error && <p role="alert">{error} {loading && <button type="button" onClick={() => setRetry(i => i + 1)}>Повторить</button>}</p>}
            {loading ? !error && <p role="status">Загружаем настройки…</p> : details ? <div className={styles.details}>
                <p>{c.product?.title} · {c.selectedSize} · {c.selectedColor} · {c.selectedMaterial?.name}</p>
                <p>Основа <strong>{formatMoney(c.pricing.quote?.basePrice ?? 0)}</strong></p>
                {c.placedItemDetails.map(({ item, hardware, view, widthCm, heightCm, price }) => (
                    <p key={item.uid}>{hardware?.name} · {view === "front" ? "Спереди" : "Сзади"} · {formatCm(widthCm)} × {formatCm(heightCm)}
                        <strong>{formatMoney(price)}</strong></p>
                ))}
                <p>Производство и сервис <strong>{formatMoney(cost)}</strong></p>
                {release?.notes.map((note, index) => <p key={index}>{note}</p>)}
            </div> : <>
                <div className={styles.row}>{edit("name")}{edit("edition")}</div>
                {edit("description")}
                {release && !release.profileComplete && <button className={styles.profileLink} disabled={locked}
                    onClick={() => void apply(settings, "card")}>Для публикации заполните бизнес-профиль</button>}
                {release?.issue && <p role="alert">{release.issue}</p>}
                {!sample ? <button type="button" className={styles.sample} disabled={locked || Boolean(release?.issue)}
                    onClick={() => void apply(settings, "order")}>
                    <span><b>Заказать образец</b>Необязательно для публикации. Скидка автора 10%.</span>
                    <strong><s>{formatMoney(cost)}</s>{formatMoney(authorSamplePrice(cost))}</strong>
                </button> : <button type="button" className={styles.sample} disabled={locked} onClick={() => void apply(settings, "card")}>
                    <span><b>{sample.decision === "approved" ? "Образец утверждён" : sample.decision === "changes" ? "Нужны правки" : sample.stage === "delivered" ? "Подтвердите образец" : "Образец заказан"}</b>
                    {!release.profileComplete ? "Заполните профиль партнёра в карточке вещи" : "Открыть карточку вещи"}</span>
                </button>}
                <div className={styles.row}>{edit("price")}
                    <div className={styles.earn}><span>Ваш заработок</span><strong>{formatMoney(settings.price - cost)}</strong></div>
                </div>
            </>}
        </div>
        <div className={styles.actions}>
            <button type="button" onClick={() => setDetails(!details)} disabled={locked}>{details ? "К настройкам" : "Детали"}</button>
            <button type="button" className={styles.primary} disabled={locked || !ready} onClick={() => setField("publish")}>Опубликовать</button>
        </div>
        {field && <EditField field={field} settings={settings} cost={cost} close={() => setField(undefined)}
            save={next => {
                if (!endpoint) { setSettings(next); c.setGuestSettings(next); setField(undefined); }
                else void apply(next, field === "publish" ? "publish" : "save");
            }} />}
    </div>;
}
