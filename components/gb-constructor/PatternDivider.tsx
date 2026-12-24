"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { GripHorizontal } from "lucide-react";
import { clamp } from "@/lib/gb-constructor/pattern-renderer/layout";
import styles from "./PatternWorkspace.module.css";

export default function PatternDivider({ preview, sheet, onCollapse }: { preview: RefObject<HTMLElement | null>; sheet?: string; onCollapse?: () => void }) {
    const property = sheet ? "--pattern-preview-dock" : "--pattern-preview";
    const handle = useRef<HTMLDivElement>(null);
    const drag = useRef<{ id: number; y: number; height: number; previous: string; available: number; footer: number; priorSized: boolean; next: number; raf: number } | null>(null);
    const [value, setValue] = useState(44);

    useEffect(() => {
        const node = preview.current;
        if (!node) return;
        const observer = new ResizeObserver(() => {
            const container = node.parentElement;
            if (!container || container.dataset.dividerDragging || container.dataset.dockAnimating || !handle.current?.offsetHeight || !container.clientHeight) return;
            setValue(Math.round(node.clientHeight / container.clientHeight * 100));
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, [preview]);

    function resize(height: number, availableAtStart?: number) {
        const workspace = preview.current?.parentElement;
        if (!workspace) return;
        const css = availableAtStart === undefined ? getComputedStyle(workspace) : undefined;
        const available = availableAtStart ?? (workspace.clientHeight - parseFloat(css!.paddingTop) - parseFloat(css!.paddingBottom));
        if (available <= 0) return;
        if(sheet) workspace.dataset.dividerSized = "true";
        workspace.style.setProperty(property, `${clamp(height / available * 100, 0, 100)}%`);
    }

    function finish(id: number, y?: number) {
        const start = drag.current;
        if (!start || start.id !== id) return;
        drag.current = null;
        cancelAnimationFrame(start.raf);
        const workspace = preview.current?.parentElement;
        if (!workspace) return;
        const moved = y !== undefined && Math.abs(y - start.y) > 3;
        const collapse = onCollapse && moved && y! - start.y > 8 && y! >= start.footer - 36;
        if (moved && !collapse) resize(start.height + y! - start.y, start.available);
        else {
            if (start.previous) workspace.style.setProperty(property, start.previous);
            else workspace.style.removeProperty(property);
            if (!start.priorSized) delete workspace.dataset.dividerSized;
        }
        delete workspace.dataset.dividerDragging;
        if (collapse) onCollapse();
        // Keep both canvas buffers stable during the gesture; refresh once after layout settles.
        requestAnimationFrame(() => {
            workspace.dispatchEvent(new Event("k52-dock-settled"));
            if (preview.current && workspace.clientHeight) setValue(Math.round(preview.current.clientHeight / workspace.clientHeight * 100));
        });
    }

    return <div ref={handle} className={styles.divider} role="separator" aria-orientation="horizontal"
        aria-label="Высота 3D и лекал" aria-controls={sheet ? "k52-model-preview k52-bottom-sheet" : "k52-model-preview k52-pattern-editor"}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`3D занимает ${value}% рабочей области`}
        tabIndex={0}
        onPointerDown={(event) => {
            if (event.button !== 0 || drag.current || !preview.current) return;
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            const workspace = preview.current.parentElement;
            if (!workspace) return;
            const css = getComputedStyle(workspace);
            const available = workspace.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
            const footer = workspace.querySelector("nav")?.getBoundingClientRect().top ?? workspace.getBoundingClientRect().bottom;
            drag.current = {
                id: event.pointerId, y: event.clientY, height: preview.current.clientHeight,
                previous: workspace.style.getPropertyValue(property), priorSized: Boolean(workspace.dataset.dividerSized),
                available, footer, next: preview.current.clientHeight, raf: 0,
            };
            if (sheet) workspace.dataset.dividerDragging = "true";
        }}
        onPointerMove={(event) => {
            const start = drag.current;
            if (start?.id !== event.pointerId) return;
            const delta = event.clientY - start.y;
            if (Math.abs(delta) <= 3 && !start.raf && start.next === start.height) return;
            start.next = start.height + delta;
            if (!start.raf) start.raf = requestAnimationFrame(() => {
                start.raf = 0;
                if (drag.current === start) resize(start.next, start.available);
            });
        }}
        onPointerUp={event => finish(event.pointerId, event.clientY)}
        onPointerCancel={event => finish(event.pointerId)}
        onLostPointerCapture={event => finish(event.pointerId)}
        onDoubleClick={() => { const workspace = preview.current?.parentElement; workspace?.style.removeProperty(property); if(workspace) delete workspace.dataset.dividerSized; }}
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
