"use client";

import { useRef, type PointerEvent } from "react";
import { k52QaBackPosition, type K52QaBackPreview, type K52QaPng } from "@/lib/gb-constructor/k52-dimensions";
import { clamp } from "@/lib/gb-constructor/pattern-renderer/layout";
import styles from "./K52SizePanel.module.css";

type Center = Pick<K52QaPng, "xFromCenterMm" | "downFromTopMm">;

export default function K52BackPrintBoard({ preview, print, disabled, onMove, onFocus }: {
    preview: K52QaBackPreview;
    print: K52QaPng;
    disabled: boolean;
    onMove: (center: Center) => void;
    onFocus?: () => void;
}) {
    const drag = useRef<{ pointer: number; center: Center; offset: DOMPoint } | null>(null);
    const { widthMm, heightMm, xFromCenterMm, downFromTopMm } = print;
    const left = xFromCenterMm - widthMm / 2;
    const top = downFromTopMm - heightMm / 2;

    function position(svg: SVGSVGElement, event: PointerEvent<SVGElement>) {
        const transform = svg.getScreenCTM();
        return transform && new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    }

    function move(x: number, y: number) {
        const next = {
            xFromCenterMm: Math.round(clamp(x, k52QaBackPosition.minX, k52QaBackPosition.maxX)),
            downFromTopMm: Math.round(clamp(y, 0, k52QaBackPosition.maxY)),
        };
        if (next.xFromCenterMm !== xFromCenterMm || next.downFromTopMm !== downFromTopMm) onMove(next);
    }

    return <svg className={styles.qaBackBoard} viewBox={preview.viewBox.join(" ")} role="img"
        aria-label="2D-проверка PNG на спинке К52" aria-describedby="k52-qa-back-help" tabIndex={0} onFocus={onFocus}
        onPointerMove={(event) => {
            const start = drag.current;
            if (start?.pointer !== event.pointerId) return;
            const point = position(event.currentTarget, event);
            if (point) move(point.x - start.offset.x, point.y - start.offset.y);
        }}
        onPointerUp={(event) => {
            if (drag.current?.pointer === event.pointerId) drag.current = null;
        }}
        onLostPointerCapture={(event) => {
            if (drag.current?.pointer === event.pointerId) drag.current = null;
        }}
        onPointerCancel={(event) => {
            const start = drag.current;
            if (start?.pointer !== event.pointerId) return;
            drag.current = null;
            onMove(start.center);
        }}
        onKeyDown={(event) => {
            if (disabled) return;
            const step = event.shiftKey ? 10 : 1;
            const delta: Record<string, [number, number]> = {
                ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
            };
            const offset = delta[event.key];
            if (!offset) return;
            event.preventDefault();
            move(xFromCenterMm + offset[0], downFromTopMm + offset[1]);
        }}>
        <polygon points={preview.outline.map(([x, y]) => `${x},${y}`).join(" ")} className={styles.qaBackOutline}
            vectorEffect="non-scaling-stroke" />
        <image href={preview.image} x={left} y={top} width={widthMm} height={heightMm}
            preserveAspectRatio="none" className={styles.qaBackArtwork} aria-hidden="true"
            onPointerDown={(event) => {
                if (disabled || drag.current || event.button !== 0) return;
                const svg = event.currentTarget.ownerSVGElement;
                const point = svg && position(svg, event);
                if (!svg || !point) return;
                svg.focus({ preventScroll: true });
                svg.setPointerCapture(event.pointerId);
                drag.current = {
                    pointer: event.pointerId,
                    center: { xFromCenterMm, downFromTopMm },
                    offset: new DOMPoint(point.x - xFromCenterMm, point.y - downFromTopMm),
                };
            }} />
        <rect x={left} y={top} width={widthMm} height={heightMm} className={styles.qaBackArtworkEdge}
            vectorEffect="non-scaling-stroke" />
    </svg>;
}
