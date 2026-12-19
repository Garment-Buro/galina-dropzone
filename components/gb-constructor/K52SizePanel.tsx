"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import styles from "./K52SizePanel.module.css";

type Piece = {
    id: string;
    label: string;
    body: boolean;
    cut: string;
    seam: string | null;
    baseCut: string | null;
    labelX: number;
    labelY: number;
};

type Calculation = {
    calculationId: string;
    bodyDeltaMm: number;
    bodyLimitMm: number;
    bodyView: [number, number, number, number];
    allView: [number, number, number, number];
    pieces: Piece[];
    release: false;
};

const cm = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const route = "/api/k52/pattern";

async function responseError(response: Response) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    return new Error(body?.error || "Не удалось получить лекала.");
}

export default function K52SizePanel({ visible, active, onLengthChange }: {
    visible: boolean;
    active: boolean;
    onLengthChange: (deltaMm: number) => void;
}) {
    const [length, setLength] = useState(0);
    const [calculation, setCalculation] = useState<Calculation | null>(null);
    const [all, setAll] = useState(false);
    const [retry, setRetry] = useState(0);
    const [failure, setFailure] = useState("");
    const [downloadError, setDownloadError] = useState("");
    const [downloading, setDownloading] = useState(false);
    const currentLength = useRef(0);
    const currentDownload = useRef<AbortController | null>(null);
    const latest = calculation?.bodyDeltaMm === length ? calculation : null;
    const limit = calculation?.bodyLimitMm ?? 50;
    const pending = !latest && !failure;

    useEffect(() => {
        if (!active || latest) return;
        const controller = new AbortController();
        const timer = window.setTimeout(async () => {
            try {
                const response = await fetch(`${route}?lengthMm=${length}`, { signal: controller.signal });
                if (!response.ok) throw await responseError(response);
                const result: Calculation = await response.json();
                if (result.release !== false || result.bodyDeltaMm !== length || !result.calculationId) {
                    throw new Error("Ответ не совпал с выбранной длиной.");
                }
                if (!controller.signal.aborted && currentLength.current === length) {
                    setFailure("");
                    setCalculation(result);
                }
            } catch (error) {
                if (!controller.signal.aborted && currentLength.current === length) {
                    setFailure(error instanceof Error ? error.message : "Не удалось пересчитать лекала.");
                }
            }
        }, calculation ? 95 : 0);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [active, calculation, latest, length, retry]);

    useEffect(() => () => currentDownload.current?.abort(), []);

    function selectLength(value: number) {
        currentDownload.current?.abort();
        currentLength.current = value;
        setLength(value);
        onLengthChange(value);
        setFailure("");
        setDownloadError("");
    }

    async function download() {
        if (!latest || currentDownload.current) return;
        const controller = new AbortController();
        currentDownload.current = controller;
        setDownloading(true);
        setDownloadError("");
        try {
            const query = new URLSearchParams({ lengthMm: String(length), format: "dxf", calculationId: latest.calculationId });
            const response = await fetch(`${route}?${query}`, { signal: controller.signal });
            if (response.status === 409 && !controller.signal.aborted) setCalculation(null);
            if (!response.ok) throw await responseError(response);
            const file = await response.blob();
            if (controller.signal.aborted || currentLength.current !== length) return;
            const href = URL.createObjectURL(file);
            const link = document.createElement("a");
            link.href = href;
            link.download = `K52-TEST-length${length >= 0 ? "+" : ""}${length}mm.dxf`;
            document.body.append(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(href), 30_000);
        } catch (error) {
            if (!controller.signal.aborted) setDownloadError(error instanceof Error ? error.message : "Скачивание не удалось.");
        } finally {
            currentDownload.current = null;
            setDownloading(false);
        }
    }

    return <section id={visible ? "k52-pattern-editor" : undefined} aria-label="Размеры К52" hidden={!visible} className={styles.panel}>
        <div className={styles.control}>
            <div className={styles.controlHeading}>
                <label htmlFor="k52-body-length">Длина корпуса</label>
                <output htmlFor="k52-body-length">{length === 0 ? "Базовая" : `${cm.format(length / 10)} см`}</output>
            </div>
            <input id="k52-body-length" type="range" min={-limit} max={limit} step={5} value={length}
                aria-valuetext={length === 0 ? "Базовая длина" : `${cm.format(length / 10)} см к базовой длине`}
                onChange={(event) => selectLength(event.currentTarget.valueAsNumber)} />
            <div className={styles.scale}>
                <span>−{limit / 10} см</span>
                <button type="button" className={styles.resetLength} disabled={length === 0} onClick={() => selectLength(0)}>Сбросить</button>
                <span>+{limit / 10} см</span>
            </div>
        </div>

        <div className={styles.board} aria-busy={pending}>
            {calculation && <svg viewBox={(all ? calculation.allView : calculation.bodyView).join(" ")}
                className={latest ? styles.drawing : `${styles.drawing} ${styles.stale}`} role="img" aria-label="Раскладка лекал К52">
                {calculation.pieces.filter((piece) => all || piece.body).map((piece) => <g key={piece.id} data-piece={piece.id}>
                    <path d={piece.cut} className={styles.cut} />
                    {piece.seam && <path d={piece.seam} className={styles.sewing} />}
                    {piece.baseCut && <path d={piece.baseCut} className={styles.baseline} />}
                    <text x={piece.labelX} y={piece.labelY} textAnchor="middle">{piece.label}</text>
                </g>)}
            </svg>}
            {(pending || failure) && <div className={styles.message} role="status">
                <span>{failure || "Считаем лекала…"}</span>
                {failure && <button type="button" onClick={() => { setFailure(""); setRetry((value) => value + 1); }}>Повторить</button>}
            </div>}
        </div>

        <div className={styles.footer}>
            <button type="button" aria-pressed={all} disabled={!calculation} onClick={() => setAll((value) => !value)}>
                {all ? "Корпус" : "Все детали"}
            </button>
            <button type="button" className={styles.download} disabled={!latest || downloading} onClick={() => void download()}>
                <Download size={16} aria-hidden="true" /> {downloading ? "Готовим DXF…" : "Скачать DXF"}
            </button>
            <p className={styles.note} role={downloadError ? "status" : undefined}>{downloadError || "Проверочный DXF · для примерки"}</p>
        </div>
    </section>;
}
