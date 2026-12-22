"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { KonvaCanvasProps } from "@/lib/gb-constructor/types";
import type { Point } from "@/lib/gb-constructor/utils/camera";
import styles from "./CanvasGrid.module.css";

type GridProps = NonNullable<KonvaCanvasProps["gridSettings"]> & { origin: Point; scale: number };

function interval(minCm: number) {
    const power = 10 ** Math.max(0, Math.floor(Math.log10(minCm)));
    return power * (minCm <= power ? 1 : minCm <= power * 2 ? 2 : minCm <= power * 5 ? 5 : 10);
}

function marks(origin: number, pixelsPerCm: number, length: number) {
    // Adapt fine lines independently of labels so zooming in never coarsens the grid.
    const step = interval(12 / pixelsPerCm);
    const major = step * interval(34 / (step * pixelsPerCm));
    const first = Math.ceil(-origin / (pixelsPerCm * step));
    const last = Math.floor((length - origin) / (pixelsPerCm * step));
    return Array.from({ length: last - first + 1 }, (_, index) => {
        const cm = (first + index) * step;
        return { cm, pos: origin + cm * pixelsPerCm, label: cm % major === 0 };
    });
}

export function CanvasGrid({ pixelsPerCm, bottom, scale, origin }: GridProps) {
    const frame = useRef<HTMLDivElement>(null);
    const [bounds, setBounds] = useState({ width: 0, height: 0 });
    useLayoutEffect(() => {
        const node = frame.current!;
        const observer = new ResizeObserver(() => setBounds({ width: node.clientWidth, height: node.clientHeight }));
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    const { width, height } = bounds;
    const x = marks(origin.x, pixelsPerCm.x * scale, width);
    const y = marks(origin.y, pixelsPerCm.y * scale, height);
    return (
        <div ref={frame} data-canvas-grid className={styles.grid} style={{ bottom: `calc(${bottom} + 50px)` }}
            role="img" aria-label="Сетка в сантиметрах от центра изделия">
            <svg width="100%" height="100%" className={styles.lines} aria-hidden="true">
                {[false, true].map(major => (
                    <path key={String(major)} opacity={major ? .3 : .11} d={[
                        ...x.filter(mark => mark.cm && mark.label === major).map(({ pos }) => `M${pos} 0v${height}`),
                        ...y.filter(mark => mark.cm && mark.label === major).map(({ pos }) => `M0 ${pos}h${width}`),
                    ].join(" ")} />
                ))}
            </svg>
            <svg width="100%" height="100%" aria-hidden="true">
                <path className={styles.axis} d={`M${origin.x} 0v${height} M0 ${origin.y}h${width}`} />
                {x.map(({ cm, label, pos }) => label && pos > 36 && pos < width - 16 &&
                    <text key={cm} x={pos} y={height - 10}>{cm}</text>)}
                {y.map(({ cm, label, pos }) => label && pos > 56 && pos < height - 27 &&
                    <text key={cm} x={14} y={pos}>{cm}</text>)}
                <text x="14" y={height - 10}>см</text>
            </svg>
        </div>
    );
}
