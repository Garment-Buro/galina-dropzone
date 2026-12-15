"use client";

import { useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import styles from "./ConstructorInstructionOverlay.module.css";

export const constructorSteps = [
    { target: "size", title: "Размер и посадка", body: "Выберите цвет и размер основы. Ползунками укажите рост и ширину изделия." },
    { target: "prints", title: "Принты и украшения", body: "Листайте ленту вбок и нажмите на принт, чтобы добавить его на вещь. Белый плюс загружает ваши изображения." },
    { target: "fonts", title: "Текст на вещи", body: "Во вкладке «Текст» выберите шрифт и напишите надпись. Чтобы изменить её позже, выберите надпись на вещи и нажмите на карандаш." },
    { target: "customer", title: "Золотой плюс", body: "Оставьте место для текста покупателя. Задайте пример и лимит знаков. Покупатель сможет заменить только сам текст." },
    { target: "canvas", title: "Размещение", body: "Перетащите принт или текст в любое место на вещи. Двумя пальцами измените размер или поверните его. Чтобы приблизить вещь, снимите выделение касанием фона." },
    { target: "measure", title: "Рулетка", body: "Включите линейки и подвиньте нулевые отметки к краям надписи или принта. Шкала в сантиметрах меняется вместе с масштабом." },
    { target: "side", title: "Две стороны", body: "Стрелки переключают перед и спинку. Нанесения на каждой стороне сохраняются отдельно." },
    { target: "save", title: "Сохраните черновик", body: "Нажмите «Далее», чтобы проверить состав и стоимость. В сохранённом черновике можно изменить дизайн и заказать образец до публикации." },
] as const;

type Props = {
    index: number;
    onChange: (index: number) => void;
    onDismiss: () => void;
    onSizeClick: () => void;
};

export function ConstructorInstructionOverlay({ index, onChange, onDismiss, onSizeClick }: Props) {
    const modal = useRef<HTMLDialogElement>(null);
    const focus = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const step = constructorSteps[index];
    const last = index === constructorSteps.length - 1;

    useLayoutEffect(() => {
        const dialog = modal.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    useLayoutEffect(() => {
        const dialog = modal.current;
        const cutout = focus.current;
        const panel = card.current;
        const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
        if (!dialog || !cutout || !panel || !target) return;
        // Track the real control through orientation changes and panel transitions.
        // On short landscape displays the explanation fits better beside the control.
        const place = () => {
            const rect = target.getBoundingClientRect();
            const dialogTop = dialog.getBoundingClientRect().top;
            const width = dialog.clientWidth;
            const height = dialog.clientHeight;
            const left = Math.max(2, rect.left - 4);
            const top = Math.max(2, rect.top - dialogTop - 4);
            const right = Math.min(width - 2, rect.right + 4);
            const bottom = Math.min(height, rect.bottom - dialogTop + 4);
            Object.assign(cutout.style, {
                left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`,
            });
            const beside = Math.max(left, width - right) >= 268 && Math.max(top, height - bottom) < 225;
            const panelWidth = Math.min(328, (beside ? Math.max(left, width - right) : width) - 24);
            const room = beside ? height : Math.max(top, height - bottom);
            panel.style.width = `${panelWidth}px`;
            panel.style.maxHeight = `${Math.max(90, room - 24)}px`;
            const centerX = (left + right - panelWidth) / 2;
            const x = beside ? left > width - right ? left - 12 - panelWidth : right + 12 : centerX;
            const y = beside ? (height - panel.offsetHeight) / 2
                : top > height - bottom ? top - 12 - panel.offsetHeight : bottom + 12;
            panel.style.left = `${Math.max(12, Math.min(x, width - panelWidth - 12))}px`;
            panel.style.top = `${Math.max(12, y)}px`;
        };
        panel.scrollTop = 0;
        place();
        const observer = new ResizeObserver(place);
        observer.observe(dialog);
        observer.observe(target);
        observer.observe(panel);
        const rail = document.querySelector("[data-tour-rail]");
        if (rail) observer.observe(rail);
        return () => observer.disconnect();
    }, [step]);

    return (
        <dialog ref={modal} className={styles.overlay} onCancel={onDismiss} aria-labelledby="constructor-tour-title">
            <div className={styles.focus} ref={focus} data-highlight={step.target}>
                {index === 0 && <button type="button" className={styles.size} onClick={onSizeClick} aria-label="Выбрать размер и цвет" />}
            </div>
            <div className={styles.card} ref={card}>
                <button type="button" className={styles.close} onClick={onDismiss} aria-label="Закрыть инструкцию конструктора">
                    <X size={18} />
                </button>
                <div aria-live="polite">
                    <span className={styles.counter}>Шаг {index + 1} из {constructorSteps.length}</span>
                    <h2 id="constructor-tour-title">{step.title}</h2>
                    <p>{step.body}</p>
                </div>
                <div className={styles.actions}>
                    <button type="button" onClick={() => index ? onChange(index - 1) : onDismiss()}>
                        {index ? "Назад" : "Пропустить"}
                    </button>
                    <button type="button" onClick={() => last ? onDismiss() : onChange(index + 1)}>
                        {last ? "Готово" : "Далее"}
                    </button>
                </div>
            </div>
        </dialog>
    );
}
