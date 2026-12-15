"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { KonvaCanvasProps } from "@/lib/gb-constructor/types";
import styles from "./CanvasRulers.module.css";

type Point = { x: number; y: number };
type RulerProps = {
    axis: "x" | "y";
    bounds: Point;
    pixels: number;
};

const thickness = 32;
const grip = 28;
const arrows: Record<string, Point> = {
    ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

function Ruler({ axis, bounds, pixels }: RulerProps) {
    const horizontal = axis === "x";
    const across = horizontal ? "y" : "x";
    const drag = useRef<(Point & { pointer: number }) | null>(null);
    const [position, setPosition] = useState<Point | null>(null);
    const limit = (point: Point) => ({
        [axis]: Math.max(0, Math.min(point[axis], bounds[axis] - grip - 48)),
        [across]: Math.max(0, Math.min(point[across], bounds[across] - thickness)),
    });
    // On short landscape phones the delete handle sits directly below the toolbar.
    const origin = limit(position ?? { x: 0, y: horizontal && bounds.y < 148 ? bounds.y - thickness : 0 });

    // Keep ticks in screen pixels so labels and the drag handle stay readable.
    // Zoom changes the number of pixels per centimetre, never the saved design.
    const length = bounds[axis] - origin[axis];
    const labelEvery = pixels >= 24 ? 1 : pixels >= 12 ? 2 : pixels >= 5 ? 5 : 10;
    const step = pixels >= 15 ? 0.5 : pixels < 2 ? 5 : 1;
    const count = Math.min(1500, Math.ceil((length - grip) / (pixels * step)));
    const width = horizontal ? length : thickness;
    const height = horizontal ? thickness : length;
    const label = horizontal ? "Горизонтальная линейка" : "Вертикальная линейка";
    return (
        <button
            type="button"
            aria-label={label}
            aria-description="Перетащите или двигайте стрелками. Двойное нажатие вернёт линейку на место."
            className={styles.ruler}
            data-pixels-per-cm={pixels}
            style={{ left: origin.x, top: origin.y, width, height }}
            onPointerDown={event => {
                if (drag.current) return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { x: event.clientX - origin.x, y: event.clientY - origin.y, pointer: event.pointerId };
            }}
            onPointerMove={event => {
                if (drag.current?.pointer !== event.pointerId) return;
                const next = limit({ x: event.clientX - drag.current.x, y: event.clientY - drag.current.y });
                setPosition({ x: next.x, y: next.y });
            }}
            onLostPointerCapture={() => { drag.current = null; }}
            onDoubleClick={() => setPosition(null)}
            onKeyDown={event => {
                const direction = arrows[event.key];
                if (!direction) return;
                event.preventDefault();
                const distance = event.shiftKey ? pixels : 1;
                const next = limit({ x: origin.x + direction.x * distance, y: origin.y + direction.y * distance });
                setPosition({ x: next.x, y: next.y });
            }}
        >
            <svg width={width} height={height} aria-hidden="true">
                <text x={horizontal ? 13 : 16} y={horizontal ? 18 : 15} className={styles.unit}>см</text>
                {Array.from({ length: count }, (_, i) => {
                    const cm = i * step;
                    const mark = grip + cm * pixels;
                    const major = cm % labelEvery === 0;
                    const size = major ? 13 : cm % 1 ? 4 : 7;
                    return <g key={i}>
                        <path d={horizontal ? `M${mark} ${thickness}v-${size}` : `M${thickness} ${mark}h-${size}`} stroke="currentColor" />
                        {major && mark < length - 8 && (
                            <text x={horizontal ? mark : 10} y={horizontal ? 11 : mark}>{cm}</text>
                        )}
                    </g>;
                })}
            </svg>
        </button>
    );
}

export function CanvasRulers({ pixelsPerCm, bottom, scale }: NonNullable<KonvaCanvasProps["rulerSettings"]> & { scale: number }) {
    const container = useRef<HTMLDivElement>(null);
    const [bounds, setBounds] = useState<Point>({ x: 0, y: 0 });
    useLayoutEffect(() => {
        const node = container.current;
        if (!node) return;
        const observer = new ResizeObserver(() => setBounds({ x: node.clientWidth, y: node.clientHeight }));
        observer.observe(node);
        return () => observer.disconnect();
    }, []);
    return (
        <div
            className={styles.area}
            ref={container}
            style={{ bottom: `calc(${bottom} + 50px)` }}
            onPointerDown={event => event.stopPropagation()}
            onTouchStart={event => event.stopPropagation()}
            onTouchMove={event => event.stopPropagation()}
            onTouchEnd={event => event.stopPropagation()}
        >
            {(["x", "y"] as const).map(axis => {
                const available = { ...bounds, [axis]: bounds[axis] - thickness - 2 };
                return available[axis] > grip + 6 && (
                    <div className={styles[axis]} key={axis}>
                        <Ruler axis={axis} bounds={available} pixels={pixelsPerCm[axis] * scale} />
                    </div>
                );
            })}
        </div>
    );
}
