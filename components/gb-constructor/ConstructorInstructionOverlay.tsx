"use client";

import { useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import styles from "./ConstructorInstructionOverlay.module.css";

export const constructorSteps = [
    { target: "size", title: "Размер и посадка", body: "Выберите размер основы. Материал и цвет меняются во вкладке «Заготовка». Ползунками укажите рост и ширину изделия." },
    { target: "prints", title: "Принты и украшения", body: "Листайте ленту вбок и нажмите на принт, чтобы добавить его на вещь. Белый плюс загружает ваши изображения." },
    { target: "fonts", title: "Текст на вещи", body: "Нажмите «Добавить текст». Цвет и шрифт выделенной надписи меняются внизу. Чтобы изменить слова, дважды коснитесь надписи на телефоне или нажмите на карандаш на компьютере." },
    { target: "customer", title: "Поле для клиентов", body: "Оставьте место для текста покупателя. Задайте пример и лимит знаков. Покупатель сможет заменить только сам текст." },
    { target: "canvas", title: "Размещение", body: "Сначала коснитесь украшения. Теперь можно переместить его, повернуть или изменить размер двумя пальцами. Коснитесь фона, чтобы снять выделение и перемещаться по рабочей области." },
    { target: "measure", title: "Сетка", body: "Совместите украшения по сетке. Шкала в сантиметрах отсчитывается от центра. Размеры выбранного слоя видны под шапкой." },
    { target: "side", title: "Две стороны", body: "Стрелки переключают перед и спинку. Нанесения на каждой стороне сохраняются отдельно." },
    { target: "save", title: "Сохраните черновик", body: "Потяните панель вверх, чтобы проверить состав и стоимость. В кабинете «Далее» открывает настройки публикации. В сохранённом черновике можно изменить дизайн и заказать образец до публикации." },
] as const;

export const storefrontSteps = constructorSteps.filter(step => step.target !== "customer");

type Props = {
    steps: readonly (typeof constructorSteps)[number][];
    empty: boolean;
    onChooseBase: () => void;
    index: number;
    onChange: (index: number) => void;
    onDismiss: () => void;
    onSizeClick: () => void;
};

export function ConstructorInstructionOverlay({ steps, empty, onChooseBase, index, onChange, onDismiss, onSizeClick }: Props) {
    const modal = useRef<HTMLDialogElement>(null);
    const focus = useRef<HTMLDivElement>(null);
    const card = useRef<HTMLDivElement>(null);
    const step = empty ? {
        target: "base", title: "Заготовка", body: "Выберите основу, затем материал и цвет. После выбора основы нажмите знак вопроса в шапке для полного обучения.",
    } : steps[index];
    const last = index === steps.length - 1;

    useLayoutEffect(() => {
        const dialog = modal.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);

    useLayoutEffect(() => {
        const area = modal.current;
        const cutout = focus.current;
        const panel = card.current;
        const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
        if (!area || !cutout || !panel || !target) return;
        // Track the real control through orientation changes and panel transitions.
        // On short landscape displays the explanation fits better beside the control.
        const place = () => {
            const rect = target.getBoundingClientRect();
            const areaTop = area.getBoundingClientRect().top;
            const width = area.clientWidth;
            const height = area.clientHeight;
            const left = Math.max(2, rect.left - 4);
            const top = Math.max(2, rect.top - areaTop - 4);
            const right = Math.min(width - 2, rect.right + 4);
            const bottom = Math.min(height, rect.bottom - areaTop + 4);
            Object.assign(cutout.style, {
                left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`,
            });
            // The native backdrop is in viewport coordinates. Punch out the
            // highlighted control, matching the rounded outline inside the dialog.
            const y1 = areaTop + top;
            const y2 = areaTop + bottom;
            const r = Math.max(0, Math.min(12, (right - left) / 2, (y2 - y1) / 2));
            const outer = `M0 0 H${window.innerWidth} V${document.documentElement.scrollHeight} H0 Z`;
            const hole = `M${left + r} ${y1} H${right - r} q${r} 0 ${r} ${r} V${y2 - r} q0 ${r} -${r} ${r} H${left + r} q-${r} 0 -${r} -${r} V${y1 + r} q0 -${r} ${r} -${r} Z`;
            area.style.setProperty("--spotlight", `path(evenodd, "${outer} ${hole}")`);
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
        observer.observe(area);
        observer.observe(target);
        observer.observe(panel);
        const rail = document.querySelector("[data-tour-rail]");
        if (rail) observer.observe(rail);
        return () => observer.disconnect();
    }, [step]);

    return (
        <dialog ref={modal} className={styles.overlay} onCancel={onDismiss} aria-labelledby="constructor-tour-title">
            <div className={styles.focus} ref={focus} data-highlight={step.target}>
                {!empty && index === 0 && <button type="button" className={styles.size} onClick={onSizeClick} aria-label="Выбрать размер" />}
            </div>
            <div className={styles.card} ref={card}>
                <button type="button" className={styles.close} onClick={onDismiss} aria-label="Закрыть инструкцию конструктора">
                    <X size={18} />
                </button>
                <div aria-live="polite">
                    {!empty && <span className={styles.counter}>Шаг {index + 1} из {steps.length}</span>}
                    <h2 id="constructor-tour-title">{step.title}</h2>
                    <p>{step.body}</p>
                </div>
                <div className={styles.actions}>
                    <button type="button" onClick={() => index ? onChange(index - 1) : onDismiss()}>
                        {index ? "Назад" : "Пропустить"}
                    </button>
                    <button type="button" onClick={() => empty ? onChooseBase() : last ? onDismiss() : onChange(index + 1)}>
                        {empty ? "Выбрать основу" : last ? "Готово" : "Далее"}
                    </button>
                </div>
            </div>
        </dialog>
    );
}
