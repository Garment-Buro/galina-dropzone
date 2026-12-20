"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { GripHorizontal } from "lucide-react";
import { clamp } from "@/lib/gb-constructor/pattern-renderer/layout";
import styles from "./PatternWorkspace.module.css";

export default function PatternDivider({ preview }: { preview: RefObject<HTMLElement | null> }) {
    const handle = useRef<HTMLDivElement>(null);
    const drag = useRef<{ id: number; y: number; height: number; previous: string } | null>(null);
    const [value, setValue] = useState(44);

    useEffect(() => {
        const node = preview.current;
        if (!node) return;
        const observer = new ResizeObserver(() => {
            const container = node.parentElement;
            if (!container || !handle.current?.offsetHeight || !container.clientHeight) return;
            setValue(Math.round(node.clientHeight / container.clientHeight * 100));
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, [preview]);

    function resize(height: number) {
        const workspace = preview.current?.parentElement;
        if (!workspace) return;
        const css = getComputedStyle(workspace);
        const available = workspace.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
        if (available <= 0) return;
        workspace.style.setProperty("--pattern-preview", `${clamp(height / available * 100, 0, 100)}%`);
    }

    return <div ref={handle} className={styles.divider} role="separator" aria-orientation="horizontal"
        aria-label="Высота 3D и лекал" aria-controls="k52-model-preview k52-pattern-editor"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`3D занимает ${value}% рабочей области`}
        tabIndex={0}
        onPointerDown={(event) => {
            if (event.button !== 0 || drag.current || !preview.current) return;
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
                id: event.pointerId, y: event.clientY, height: preview.current.clientHeight,
                previous: preview.current.parentElement?.style.getPropertyValue("--pattern-preview") || "",
            };
        }}
        onPointerMove={(event) => {
            const start = drag.current;
            if (start?.id === event.pointerId) resize(start.height + event.clientY - start.y);
        }}
        onPointerUp={(event) => { if (drag.current?.id === event.pointerId) drag.current = null; }}
        onPointerCancel={(event) => {
            const start = drag.current;
            if (start?.id !== event.pointerId) return;
            preview.current?.parentElement?.style.setProperty("--pattern-preview", start.previous);
            drag.current = null;
        }}
        onLostPointerCapture={(event) => { if (drag.current?.id === event.pointerId) drag.current = null; }}
        onDoubleClick={() => preview.current?.parentElement?.style.removeProperty("--pattern-preview")}
        onKeyDown={(event) => {
            const height = preview.current?.clientHeight ?? 0;
            const step = event.shiftKey ? 60 : 20;
            const targets: Partial<Record<string, number>> = {
                ArrowUp: height - step, ArrowDown: height + step, Home: 0, End: Infinity,
            };
            const target = targets[event.key];
            if (target === undefined) return;
            event.preventDefault();
            resize(target);
        }}>
        <GripHorizontal size={23} aria-hidden="true" />
    </div>;
}
