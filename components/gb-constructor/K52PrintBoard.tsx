"use client";

import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { k52PrintHeightMm, k52PrintWidthLimits, k52QaPrintPanels, k52QaPrintPosition, type K52QaPrintPreview, type K52QaPng } from "@/lib/gb-constructor/k52-dimensions";
import { clamp } from "@/lib/gb-constructor/pattern-renderer/layout";
import styles from "./K52SizePanel.module.css";

export type K52PrintPlacement = Pick<K52QaPng, "widthMm" | "heightMm" | "xFromCenterMm" | "downFromTopMm">;
type Point = { x: number; y: number };
type Drag = { pointer: number; placement: K52PrintPlacement; start: Point; corner?: Point };
const handleRadiusPx = 22;

export default function K52PrintBoard({ preview, print, disabled, onChange, onFocus }: {
    preview: K52QaPrintPreview;
    print: K52QaPng;
    disabled: boolean;
    onChange: (placement: Partial<K52PrintPlacement>) => void;
    onFocus?: () => void;
}) {
    const board = useRef<SVGSVGElement>(null);
    const drag = useRef<Drag | null>(null);
    const [mmPerPixel, setMmPerPixel] = useState(0);
    const { widthMm, heightMm, xFromCenterMm, downFromTopMm } = print;
    const left = xFromCenterMm - widthMm / 2;
    const top = downFromTopMm - heightMm / 2;
    const [minX, minY, boardWidth, boardHeight] = preview.viewBox;
    const radius = handleRadiusPx * mmPerPixel;
    const corner = drag.current?.corner ?? {
        x: left + widthMm + 2 * radius < minX + boardWidth ? 1 : -1,
        y: top + heightMm + 2 * radius < minY + boardHeight ? 1 : -1,
    };
    const cornerPoint = { x: xFromCenterMm + corner.x * widthMm / 2, y: downFromTopMm + corner.y * heightMm / 2 };
    const handle = {
        x: clamp(cornerPoint.x + corner.x * radius, minX + radius, minX + boardWidth - radius),
        y: clamp(cornerPoint.y + corner.y * radius, minY + radius, minY + boardHeight - radius),
    };
    const hitWidth = Math.max(widthMm, 2 * radius);
    const hitHeight = Math.max(heightMm, 2 * radius);

    useLayoutEffect(() => {
        const svg = board.current;
        if (!svg) return;
        function measure() {
            const matrix = board.current?.getScreenCTM();
            const scale = matrix && Math.hypot(matrix.a, matrix.b);
            if (scale) setMmPerPixel(1 / scale);
        }
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(svg);
        return () => observer.disconnect();
    }, [preview.viewBox]);

    function position(svg: SVGSVGElement, event: PointerEvent<SVGElement>) {
        const transform = svg.getScreenCTM();
        return transform && new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    }

    function move(x: number, y: number) {
        const next = {
            xFromCenterMm: Math.round(clamp(x, k52QaPrintPosition.minX, k52QaPrintPosition.maxX)),
            downFromTopMm: Math.round(clamp(y, 0, k52QaPrintPosition.maxY)),
        };
        if (next.xFromCenterMm !== xFromCenterMm || next.downFromTopMm !== downFromTopMm) onChange(next);
    }

    function resize(width: number) {
        const { min, max } = k52PrintWidthLimits(preview.pixels);
        const nextWidth = clamp(Math.round(width), min, max);
        if (nextWidth !== widthMm) onChange({ widthMm: nextWidth, heightMm: k52PrintHeightMm(nextWidth, preview.pixels) });
    }

    function begin(event: PointerEvent<SVGElement>, handleCorner?: Point) {
        if (disabled || drag.current || event.button !== 0) return;
        const svg = board.current;
        const point = svg && position(svg, event);
        if (!svg || !point) return;
        svg.focus({ preventScroll: true });
        svg.setPointerCapture(event.pointerId);
        drag.current = {
            pointer: event.pointerId,
            placement: { widthMm, heightMm, xFromCenterMm, downFromTopMm },
            start: point,
            corner: handleCorner,
        };
    }

    function updateGesture(event: PointerEvent<SVGSVGElement>) {
        const gesture = drag.current;
        if (disabled || gesture?.pointer !== event.pointerId) return;
        const point = position(event.currentTarget, event);
        if (!point) return;
        const dx = point.x - gesture.start.x;
        const dy = point.y - gesture.start.y;
        if (gesture.corner) {
            const ratio = preview.pixels.height / preview.pixels.width;
            // Project the drag onto the print diagonal. The design keeps its center and aspect ratio.
            const change = 2 * (gesture.corner.x * dx + gesture.corner.y * dy * ratio) / (1 + ratio * ratio);
            resize(gesture.placement.widthMm + change);
        } else {
            move(gesture.placement.xFromCenterMm + dx, gesture.placement.downFromTopMm + dy);
        }
    }

    return <svg ref={board} className={styles.qaPrintBoard} viewBox={preview.viewBox.join(" ")} role="img"
        aria-label={`2D-проверка PNG. ${k52QaPrintPanels[preview.panel].label}`} aria-describedby="k52-qa-print-help" tabIndex={0} onFocus={onFocus}
        onPointerMove={updateGesture}
        onPointerUp={(event) => {
            if (drag.current?.pointer !== event.pointerId) return;
            updateGesture(event);
            drag.current = null;
        }}
        onLostPointerCapture={(event) => {
            if (drag.current?.pointer === event.pointerId) drag.current = null;
        }}
        onPointerCancel={(event) => {
            const start = drag.current;
            if (start?.pointer !== event.pointerId) return;
            drag.current = null;
            onChange(start.placement);
        }}
        onKeyDown={(event) => {
            if (disabled) return;
            const step = event.shiftKey ? 10 : 1;
            if (["+", "=", "-"].includes(event.key)) {
                event.preventDefault();
                resize(widthMm + (event.key === "-" ? -step : step));
                return;
            }
            const delta: Record<string, [number, number]> = {
                ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
            };
            const offset = delta[event.key];
            if (!offset) return;
            event.preventDefault();
            move(xFromCenterMm + offset[0], downFromTopMm + offset[1]);
        }}>
        <polygon points={preview.outline.map(([x, y]) => `${x},${y}`).join(" ")} className={styles.qaPrintOutline}
            vectorEffect="non-scaling-stroke" />
        <rect x={xFromCenterMm - hitWidth / 2} y={downFromTopMm - hitHeight / 2}
            width={hitWidth} height={hitHeight} fill="transparent" className={styles.qaPrintArtwork}
            aria-hidden="true" onPointerDown={event => begin(event)} />
        <image href={preview.image} x={left} y={top} width={widthMm} height={heightMm}
            preserveAspectRatio="none" pointerEvents="none" aria-hidden="true" />
        <rect x={left} y={top} width={widthMm} height={heightMm} className={styles.qaPrintArtworkEdge}
            vectorEffect="non-scaling-stroke" />
        {mmPerPixel > 0 && <g aria-hidden="true">
            <path d={`M${cornerPoint.x},${cornerPoint.y} L${handle.x},${handle.y}`} className={styles.qaPrintHandleConnector}
                vectorEffect="non-scaling-stroke" />
            <g transform={`translate(${handle.x} ${handle.y}) scale(${mmPerPixel})`} data-k52-print-resize
                data-corner-x={corner.x} data-corner-y={corner.y}
                className={styles.qaPrintResizeHandle} data-reverse={corner.x !== corner.y || undefined}
                onPointerDown={event => begin(event, corner)}>
                <circle r={handleRadiusPx} fill="transparent" />
                <circle r={9} className={styles.qaPrintHandleDisc} />
                <path d="M-4 -1v-3h3 M1 4h3V1 M-4 -4l8 8" className={styles.qaPrintHandleIcon} />
            </g>
        </g>}
    </svg>;
}
