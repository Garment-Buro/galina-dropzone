"use client";

import { useState } from "react";

import type { MeasurementRange } from "@/lib/gb-constructor/types";

import styles from './FitSlider.module.css';

type FitSliderProps = {
    label: string;
    helper?: string;
    value: number;
    range: MeasurementRange;
    tickStep: number;
    onChange: (value: number) => void;
};

export function FitSlider({ label, helper, value, range, tickStep, onChange }: FitSliderProps) {
    const tickValues = Array.from(
        { length: Math.floor((range.max - range.min) / tickStep) + 1 },
        (_, index) => range.min + index * tickStep,
    ).filter((tick) => tick <= range.max);
    const markValues = Array.from(new Set([...tickValues, range.max])).sort((a, b) => a - b);
    const getPercent = (measurement: number) => (
        ((measurement - range.min) / Math.max(1, range.max - range.min)) * 100
    );
    const valuePercent = getPercent(value);
    const defaultPercent = getPercent(range.defaultValue);
    const [isInteracting, setIsInteracting] = useState(false);

    return (
        <div className={styles.slider}>
            <div className={styles.labelColumn}>
                <p className={styles.label}>{label}</p>
                {helper ? (
                    <p className={styles.helper}>{helper}</p>
                ) : null}
            </div>
            <div className={styles.labelColumn}>
                <div className={styles.trackArea}>
                    <div className={styles.track}>
                        <div className={styles.trackLine} />
                        {markValues.map((tick) => (
                            <span
                                key={`mark-${tick}`}
                                className={styles.tick}
                                style={{ left: `${getPercent(tick)}%` }}
                            />
                        ))}
                        <span
                            className={styles.defaultMark}
                            style={{ left: `${defaultPercent}%` }}
                            aria-hidden="true"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12" fill="none">
                                <ellipse cx="5.95041" cy="6" rx="5.95041" ry="6" fill="#D3D3D3" />
                            </svg>
                        </span>
                        <span
                            className={`${styles.thumb} ${isInteracting ? styles.thumbActive : styles.thumbIdle}`}
                            style={{ left: `${valuePercent}%` }}
                            aria-hidden="true"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none">
                                <ellipse cx="7.93257" cy="8" rx="7.93257" ry="8" fill="black" />
                            </svg>
                        </span>
                        <span
                            className={`${styles.valueLabel} ${isInteracting ? styles.thumbActive : styles.thumbIdle}`}
                            style={{ left: `${valuePercent}%` }}
                        >
                            {value}
                        </span>
                        <input
                            type="range"
                            min={range.min}
                            max={range.max}
                            value={value}
                            onChange={(event) => onChange(Number(event.target.value))}
                            onPointerDown={() => setIsInteracting(true)}
                            onPointerUp={() => setIsInteracting(false)}
                            onPointerCancel={() => setIsInteracting(false)}
                            onFocus={() => setIsInteracting(true)}
                            onBlur={() => setIsInteracting(false)}
                            className={styles.range}
                            aria-label={label}
                        />
                    </div>
                    <div className={styles.tickLabels}>
                        {markValues.map((tick) => (
                            <span
                                key={`label-${tick}`}
                                className={styles.tickLabel}
                                style={{ left: `${getPercent(tick)}%` }}
                            >
                                {tick}
                            </span>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
