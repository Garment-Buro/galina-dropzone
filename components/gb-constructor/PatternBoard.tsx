"use client";

import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Maximize, ScanLine, ZoomIn } from "lucide-react";
import {
    artworkHandles, initialView, makeBoard, paintBoard, pieceAt,
    type Board, type Guides, type Mode, type Point, type SeamSide, type View,
} from "@/lib/gb-constructor/pattern-renderer/board";
import { clamp, insideArtwork, type Artwork, type PatternLayout } from "@/lib/gb-constructor/pattern-renderer/layout";
import styles from "./PatternWorkspace.module.css";

type Props = {
    layout: PatternLayout;
    part: number;
    mode: Mode;
    side: SeamSide;
    paper?: boolean;
    layers: Artwork[];
    selectedId: string | null;
    snap: boolean;
    onSelect(part: number, id: string | null): void;
    onPickPart(part: number): void;
    onReset?(): void;
    onEnlarge?(): void;
    tools?: ReactNode;
    onDraft(layers: Artwork[]): void;
    onCommit(layer: Artwork): void;
};

type Edit = {
    pointer: number;
    art: Artwork;
    board: Board;
    start: Point;
    handle?: ReturnType<typeof artworkHandles>[number];
};
type Pan = { pointer: number; point: Point; startView: View; part: number | undefined; moved: boolean };
type Pinch = { midpoint: Point; distance: number };
const vector = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const arrows: Record<string, Point> = {
    ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

function anchoredZoom(view: View, width: number, height: number, from: Point, to: Point, factor: number) {
    const zoom = clamp(view.zoom * factor, 1, 5);
    const ratio = zoom / view.zoom;
    const centerX = width / 2;
    const centerY = height / 2 - 4;
    return {
        zoom,
        x: clamp(to.x - centerX - (from.x - centerX - view.x) * ratio, -width * zoom / 2, width * zoom / 2),
        y: clamp(to.y - centerY - (from.y - centerY - view.y) * ratio, -height * zoom / 2, height * zoom / 2),
    };
}

export default function PatternBoard(props: Props) {
    const { mode, part, layout, side } = props;
    const canvas = useRef<HTMLCanvasElement>(null);
    const [zoomed, setZoomed] = useState(false);
    const latest = useRef(props);
    const view = useRef(initialView);
    const pointers = useRef(new Map<number, Point>());
    const pinching = useRef<Pinch | null>(null);
    const edit = useRef<Edit | null>(null);
    const pan = useRef<Pan | null>(null);
    const draft = useRef<Artwork | null>(null);
    const guides = useRef<Guides | null>(null);
    const animation = useRef(0);
    const fitKey = mode === "piece" ? `piece-${part}` : mode === "seam" ? `seam-${side}` : mode;

    function measure(node: HTMLCanvasElement) {
        const { layout, part, mode, side, paper } = latest.current;
        return makeBoard(node.clientWidth, node.clientHeight, layout.pieces, { part, mode, side, view: view.current, paper });
    }

    function draw() {
        if (animation.current) return;
        animation.current = requestAnimationFrame(() => {
            animation.current = 0;
            const node = canvas.current;
            if (!node) return;
            const { layers, layout, part, selectedId, mode, paper } = latest.current;
            const layer = draft.current;
            const rendered = layer ? layers.map((art) => art.id === layer.id ? layer : art) : layers;
            paintBoard(node, layout, measure(node), layer?.part ?? part, rendered,
                layer ?? layers.find(({ id }) => id === selectedId), guides.current, mode, paper);
        });
    }

    useLayoutEffect(() => {
        latest.current = props;
        draw();
    });

    useLayoutEffect(() => {
        view.current = initialView;
        setZoomed(false);
        draw();
    }, [fitKey]);

    useLayoutEffect(() => {
        const node = canvas.current;
        if (!node) return;
        const resize = new ResizeObserver(draw);
        resize.observe(node);
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = node.getBoundingClientRect();
            const point = { x: event.clientX - rect.x, y: event.clientY - rect.y };
            zoom(Math.exp(-event.deltaY * .002), point);
        };
        node.addEventListener("wheel", wheel, { passive: false });
        return () => {
            resize.disconnect();
            node.removeEventListener("wheel", wheel);
            cancelAnimationFrame(animation.current);
            animation.current = 0;
        };
    }, []);

    useLayoutEffect(() => {
        if (canvas.current?.offsetWidth || !pointers.current.size) return;
        pointers.current.clear();
        edit.current = draft.current = pan.current = guides.current = pinching.current = null;
        props.onDraft(props.layers);
    });

    function zoom(factor: number, anchor?: Point) {
        const node = canvas.current;
        if (!node || edit.current || pointers.current.size) return;
        const width = node.clientWidth;
        const height = node.clientHeight;
        const at = anchor ?? { x: width / 2, y: height / 2 };
        view.current = anchoredZoom(view.current, width, height, at, at, factor);
        setZoomed(view.current.zoom > 1 || Math.abs(view.current.x) + Math.abs(view.current.y) > 0.1);
        draw();
    }

    function screenPoint(event: PointerEvent<HTMLCanvasElement>): Point {
        const rect = event.currentTarget.getBoundingClientRect();
        return { x: event.clientX - rect.x, y: event.clientY - rect.y };
    }

    function pinchPoints(): Pinch {
        const [a, b] = Array.from(pointers.current.values());
        return { midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.max(distance(a, b), 1) };
    }

    function start(event: PointerEvent<HTMLCanvasElement>) {
        if (event.button !== 0 || pointers.current.size >= 2) return;
        const node = event.currentTarget;
        const screen = screenPoint(event);
        node.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, screen);
        if (pointers.current.size === 2) {
            edit.current = null;
            draft.current = null;
            guides.current = null;
            pan.current = null;
            pinching.current = pinchPoints();
            props.onDraft(props.layers);
            draw();
            return;
        }

        const board = measure(node);
        const point = { x: (screen.x - board.x) / board.scale, y: (screen.y - board.y) / board.scale };
        const active = props.layers.find(({ id }) => id === props.selectedId);
        const activeSlot = active && board.slots.find(({ piece }) => piece.index === active.part);
        if (active && activeSlot) {
            const relative = vector(point, activeSlot);
            const touch = event.pointerType !== "mouse";
            const reach = clamp(Math.min(active.width, active.height) * board.scale / 3, 6, touch ? 16 : 9);
            const handle = artworkHandles(active, board.scale).reduce<{ hit?: Edit["handle"]; best: number }>(
                (result, handle) => {
                    const d = distance(relative, handle.point) * board.scale;
                    return d < result.best ? { hit: handle, best: d } : result;
                }, { best: reach },
            ).hit;
            if (handle) {
                edit.current = { pointer: event.pointerId, art: active, board, start: point, handle };
                return;
            }
        }

        const art = props.layers.findLast((art) => {
            const slot = board.slots.find(({ piece }) => piece.index === art.part);
            if (!slot) return false;
            const dx = point.x - slot.x, dy = point.y - slot.y;
            if (insideArtwork(art, dx, dy)) return true;
            return event.pointerType === "touch" && pieceAt(board, point)?.piece.index === art.part &&
                Math.hypot(dx - art.x, dy - art.y) * board.scale <= 10;
        });
        if (art) {
            props.onSelect(art.part, art.id);
            edit.current = { pointer: event.pointerId, art, board, start: point };
            return;
        }
        pan.current = { pointer: event.pointerId, point: screen, startView: view.current, part: pieceAt(board, point, true)?.piece.index, moved: false };
    }

    function move(event: PointerEvent<HTMLCanvasElement>) {
        if (!pointers.current.has(event.pointerId)) return;
        const screen = screenPoint(event);
        pointers.current.set(event.pointerId, screen);
        const previousPinch = pinching.current;
        if (previousPinch && pointers.current.size === 2) {
            const next = pinchPoints();
            view.current = anchoredZoom(view.current, event.currentTarget.clientWidth, event.currentTarget.clientHeight,
                previousPinch.midpoint, next.midpoint, next.distance / previousPinch.distance);
            setZoomed(view.current.zoom > 1 || Math.abs(view.current.x) + Math.abs(view.current.y) > 0.1);
            pinching.current = next;
            draw();
            return;
        }
        const panning = pan.current;
        if (panning?.pointer === event.pointerId) {
            const shift = vector(screen, panning.point);
            panning.moved ||= Math.hypot(shift.x, shift.y) > 4;
            if (panning.moved) {
                const { clientWidth, clientHeight } = event.currentTarget;
                view.current = {
                    zoom: panning.startView.zoom,
                    x: clamp(panning.startView.x + shift.x, -clientWidth * view.current.zoom / 2, clientWidth * view.current.zoom / 2),
                    y: clamp(panning.startView.y + shift.y, -clientHeight * view.current.zoom / 2, clientHeight * view.current.zoom / 2),
                };
                setZoomed(true);
                draw();
            }
            return;
        }
        const start = edit.current;
        if (start?.pointer !== event.pointerId) return;
        const { art, board, handle } = start;
        const point = { x: (screen.x - board.x) / board.scale, y: (screen.y - board.y) / board.scale };
        const shift = vector(point, start.start);
        if (!draft.current && Math.hypot(shift.x, shift.y) * board.scale < (event.pointerType === "touch" ? 5 : 2)) return;
        const origin = board.slots.find(({ piece }) => piece.index === art.part)!;
        let next: Artwork;
        if (handle?.kind === "rotate") {
            const center = { x: origin.x + art.x, y: origin.y + art.y };
            const a = vector(start.start, center);
            const b = vector(point, center);
            let angle = art.angle + (Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x)) * 180 / Math.PI;
            if (event.shiftKey || props.snap && Math.abs(angle - Math.round(angle / 15) * 15) < 3) {
                angle = Math.round(angle / 15) * 15;
            }
            next = { ...art, angle: Math.round((((angle + 540) % 360) - 180) * 10) / 10 };
        } else if (handle?.kind === "scale") {
            const diagonal = vector(handle.point, handle.opposite);
            const delta = (shift.x * diagonal.x + shift.y * diagonal.y) / (art.width ** 2 + art.height ** 2);
            const limit = 1200 / Math.max(art.width, art.height);
            const factor = clamp(1 + delta, Math.min(1 / Math.min(art.width, art.height), limit), limit);
            next = {
                ...art, x: handle.opposite.x + diagonal.x * factor / 2, y: handle.opposite.y + diagonal.y * factor / 2,
                width: art.width * factor, height: art.height * factor,
            };
        } else {
            const center = { x: origin.x + art.x + shift.x, y: origin.y + art.y + shift.y };
            const hit = pieceAt(board, center);
            // Do not lose the design when a finger crosses a gap between pieces.
            if (props.paper && props.mode === "all" && !hit) return;
            const slot = hit ?? origin;
            const relative = vector(center, slot);
            const [width, height] = slot.piece.size;
            const centerX = props.snap && Math.abs(relative.x - width / 2) * board.scale < 5;
            const centerY = props.snap && Math.abs(relative.y - height / 2) * board.scale < 5;
            const x = centerX ? width / 2 : props.snap ? Math.round(relative.x / 5) * 5 : relative.x;
            const y = centerY ? height / 2 : props.snap ? Math.round(relative.y / 5) * 5 : relative.y;
            guides.current = { x: centerX, y: centerY };
            next = {
                ...art, part: slot.piece.index, x: clamp(x, -400, width + 400), y: clamp(y, -400, height + 400),
                wrap: art.wrap && slot.piece.index < 3,
            };
        }
        draft.current = next;
        props.onDraft(props.layers.map((item) => item.id === art.id ? next : item));
        draw();
    }

    function end(event: PointerEvent<HTMLCanvasElement>, save: boolean) {
        if (!pointers.current.delete(event.pointerId)) return;
        if (pinching.current) {
            pinching.current = null;
            const remaining = pointers.current.entries().next().value;
            if (remaining) pan.current = { pointer: remaining[0], point: remaining[1], startView: view.current, part: undefined, moved: true };
            return;
        }
        if (edit.current?.pointer === event.pointerId) {
            edit.current = null;
            const next = draft.current;
            draft.current = null;
            guides.current = null;
            if (save && next) props.onCommit(next);
            else props.onDraft(props.layers);
            draw();
        }
        if (pan.current?.pointer === event.pointerId) {
            const { part, moved } = pan.current;
            pan.current = null;
            if (save && !moved) {
                if (part === undefined || part === props.part && props.mode !== "all") props.onSelect(props.part, null);
                else props.onPickPart(part);
            }
        }
    }

    function fit() {
        view.current = initialView;
        setZoomed(false);
        draw();
    }

    const reset = zoomed || mode !== "all";
    const zoomLabel = reset ? "Все лекала" : "Увеличить деталь";
    return <>
        <canvas ref={canvas} className={styles.board} tabIndex={0}
            aria-label="Раскладка лекал. Стрелки перемещают принт, плюс и минус меняют масштаб."
            onPointerDown={start} onPointerMove={move}
            onPointerUp={(event) => end(event, true)} onPointerCancel={(event) => end(event, false)}
            onLostPointerCapture={(event) => end(event, false)}
            onKeyDown={(event) => {
                if (["+", "=", "-", "0"].includes(event.key)) {
                    event.preventDefault();
                    if (event.key === "0") fit();
                    else zoom(event.key === "-" ? 1 / 1.35 : 1.35);
                    return;
                }
                const shift = arrows[event.key];
                const selected = props.layers.find(({ id }) => id === props.selectedId);
                if (!shift || !selected || edit.current) return;
                event.preventDefault();
                const mm = event.shiftKey ? 10 : 1;
                const [w, h] = layout.pieces[selected.part].size;
                props.onCommit({
                    ...selected, x: clamp(selected.x + shift.x * mm, -400, w + 400),
                    y: clamp(selected.y + shift.y * mm, -400, h + 400),
                });
            }} />
        {props.paper ? <div className={styles.boardTools} role="group" aria-label="Инструменты лекал">
            {props.tools}
            <button type="button" className={styles.boardZoom} aria-label={zoomLabel}
            title={zoomLabel} onClick={() => {
                if (reset) { fit(); props.onReset?.(); }
                else props.onEnlarge?.();
            }}>{reset ? <Maximize size={20} /> : <ZoomIn size={21} />}</button></div> : zoomed && <button type="button" className={styles.fitBoard} aria-label="Вписать лекала"
            title="Вписать лекала" onClick={fit}><ScanLine size={17} /></button>}
    </>;
}
