"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { GripHorizontal } from "lucide-react";
import { clamp } from "@/lib/gb-constructor/pattern-renderer/layout";
import styles from "./PatternWorkspace.module.css";

export default function PatternDivider({ preview, sheet, onCollapse }: { preview: RefObject<HTMLElement | null>; sheet?: string; onCollapse?: () => void }) {
    const property = sheet ? "--pattern-preview-dock" : "--pattern-preview";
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
        workspace.style.setProperty(property, `${clamp(height / available * 100, 0, 100)}%`);
    }

    function finish(id: number, y?: number) {
        const start = drag.current;
        if (!start || start.id !== id) return;
        drag.current = null;
        const workspace = preview.current?.parentElement;
        if (workspace) delete workspace.dataset.dividerDragging;
        if (y === undefined) workspace?.style.setProperty(property, start.previous);
        else if (onCollapse && workspace && y - start.y > 8) {
            const nav = workspace.querySelector("nav");
            const footer = nav?.getBoundingClientRect().top ?? workspace.getBoundingClientRect().bottom;
            // A short downward drag just resizes; dismiss only beside the actual bottom bar.
            if (y >= footer - 36) {
                workspace.style.setProperty(property, start.previous);
                onCollapse();
            }
        }
    }

    return <div ref={handle} className={styles.divider} role="separator" aria-orientation="horizontal"
        aria-label="Высота 3D и лекал" aria-controls={sheet ? "k52-model-preview k52-bottom-sheet" : "k52-model-preview k52-pattern-editor"}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`3D занимает ${value}% рабочей области`}
        tabIndex={0}
        onPointerDown={(event) => {
            if (event.button !== 0 || drag.current || !preview.current) return;
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            if (sheet && preview.current.parentElement) preview.current.parentElement.dataset.dividerDragging = "true";
            drag.current = {
                id: event.pointerId, y: event.clientY, height: preview.current.clientHeight,
                previous: preview.current.parentElement?.style.getPropertyValue(property) || "",
            };
        }}
        onPointerMove={(event) => {
            const start = drag.current;
            if (start?.id === event.pointerId && Math.abs(event.clientY - start.y) > 3) resize(start.height + event.clientY - start.y);
        }}
        onPointerUp={event => finish(event.pointerId, event.clientY)}
        onPointerCancel={event => finish(event.pointerId)}
        onLostPointerCapture={event => finish(event.pointerId)}
        onDoubleClick={() => preview.current?.parentElement?.style.removeProperty(property)}
        onKeyDown={(event) => {
            if (onCollapse && event.key === "Enter") { onCollapse(); return; }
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
        {onCollapse ? <span aria-hidden="true" /> : <GripHorizontal size={23} aria-hidden="true" />}
    </div>;
}
