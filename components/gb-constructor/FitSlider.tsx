"use client";

import type { MeasurementRange } from "@/lib/gb-constructor/types";
import { heightForLength, nearestLength, type LengthScale } from "@/lib/gb-constructor/fit-guide";
import styles from "./FitSlider.module.css";

type FitSliderProps = {
    label: string;
    value: number;
    range: MeasurementRange | LengthScale;
    onChange: (value: number) => void;
};

const cm = (value: number) => String(value).replace(".", ",");

export function FitSlider({ label, value, range, onChange }: FitSliderProps) {
    const scale = "minHeight" in range ? range : undefined;
    const max = scale ? nearestLength(scale, scale.max) : range.max;
    const span = Math.round(max - range.min);
    const percent = (measurement: number) => span ? (measurement - range.min) / span * 100 : 0;
    const position = (measurement: number) => ({ left: `${percent(measurement)}%` });
    const caption = (measurement: number) => scale ? heightForLength(scale, measurement) : measurement;
    const { defaultValue: base } = range;
    const count = Math.min(24, span);
    const ticks = Array.from({ length: count + 1 }, (_, index) => range.min + span * index / (count || 1));
    // Keep the selected height readable, including between the ordinary graduations.
    const spacing = Math.max(1, Math.ceil(span / (scale ? 7 : 9)));
    const labels = [value];
    const addLabel = (tick: number) => {
        if (labels.every(other => Math.abs(percent(other) - percent(tick)) >= (scale ? 12 : 10)
            && caption(other) !== caption(tick))) labels.push(tick);
    };
    addLabel(base);
    for (const dir of [-1, 1]) {
        for (let tick = base + dir * spacing; tick > range.min && tick < max; tick += dir * spacing)
            addLabel(tick);
    }
    addLabel(range.min);
    addLabel(max);
    const distance = Math.abs(percent(base) - percent(value));
    const showBase = scale && distance >= (Number.isInteger(base) ? 7 : 21);
    const near = distance < 10 ? (value > base ? "left" : "right") : undefined;

    return (
        <div className={styles.slider}>
            <div className={styles.labelColumn}>
                <p className={styles.label}>{label}</p>
                {scale && <p className={styles.helper}>Соответствует росту:</p>}
            </div>
            <div className={styles.trackArea}>
                <div className={styles.track} aria-hidden="true">
                    {ticks.map((tick, index) => <span key={index} className={styles.tick} style={position(tick)} />)}
                    <span className={styles.defaultMark} style={position(base)} />
                    {showBase && <span className={styles.defaultValue} data-near={near} style={position(base)}>{cm(base)}</span>}
                    <span className={styles.thumb} style={position(value)} />
                    <span className={styles.valueLabel} style={position(value)}>{cm(value)}</span>
                </div>
                <input type="range" min={range.min} max={max} step={1} value={value} disabled={!span}
                    onChange={event => onChange(event.target.valueAsNumber)}
                    className={styles.range} aria-label={label}
                    aria-valuetext={scale ? `${cm(value)} см, соответствует росту ${caption(value)} см` : `${value} см`}
                />
                <div className={styles.tickLabels} aria-hidden="true">
                    {labels.filter(tick => scale || tick !== value).sort((a, b) => a - b).map(tick => (
                        <span key={tick} data-active={tick === value} style={position(tick)}>{cm(caption(tick))}</span>
                    ))}
                </div>
            </div>
        </div>
    );
}
