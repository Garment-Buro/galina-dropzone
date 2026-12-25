"use client";

import { clientId } from "@/lib/gb-constructor/client-id";
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Maximize, ScanLine, X, ZoomIn } from "lucide-react";
import {
    areaOf, areaView, artworkHandles, initialView, makeBoard, paintBoard, pieceAt,
    type Board, type Guides, type Mode, type Point, type SeamSide, type View,
} from "@/lib/gb-constructor/pattern-renderer/board";
import { makeMark, type Tool } from "@/lib/gb-constructor/pattern-renderer/finishing";
import { hood, hoodWidth, inside, isFront, nearbyEdge, pocket } from "@/lib/gb-constructor/pattern-renderer/schematic";
import { clamp, insideArtwork, type Artwork, type PatternLayout } from "@/lib/gb-constructor/pattern-renderer/layout";
import styles from "./PatternWorkspace.module.css";

type Props = {
    layout: PatternLayout;
    part: number;
    mode: Mode;
    side: SeamSide;
    paper?: boolean;
    focusVersion?:number;
    tool?: Tool;
    target?: { part: number };
    navigating?: boolean;
    onAdd?(layer: Artwork): void;
    layers: Artwork[];
    selectedId: string | null;
    snap: boolean;
    onSelect(part: number, id: string | null): void;
    onRemove?(id: string): void;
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

function anchoredZoom(view: View, width: number, height: number, from: Point, to: Point, factor: number, paper?: boolean) {
    const zoom = clamp(view.zoom * factor, 1, 5);
    const ratio = zoom / view.zoom;
    const centerX = width / 2;
    const centerY = height / 2 - (paper ? 0 : 4);
    const bound = (zoom - (paper ? 1 : 0)) / 2;
    return {
        zoom,
        x: clamp(to.x - centerX - (from.x - centerX - view.x) * ratio, -width * bound, width * bound),
        y: clamp(to.y - centerY - (from.y - centerY - view.y) * ratio, -height * bound, height * bound),
    };
}

export default function PatternBoard(props: Props) {
    const { mode, part, layout, side } = props;
    const canvas = useRef<HTMLCanvasElement>(null);
    const deleteCorner = useRef<HTMLButtonElement>(null);
    const [hint, setHint] = useState("");
    const [warning, setWarning] = useState<string>();
    const [zoomed, setZoomed] = useState(false);
    const latest = useRef(props);
    const view = useRef(initialView);
    const autoFit = useRef(false);
    const pointers = useRef(new Map<number, Point>());
    const pinching = useRef<Pinch | null>(null);
    const edit = useRef<Edit | null>(null);
    const stroke = useRef<{ pointer: number; slot: Board["slots"][number]; board: Board; path: Point[]; tool: Tool; id: string; dirty: boolean } | null>(null);
    const pan = useRef<Pan | null>(null);
    const draft = useRef<Artwork | null>(null);
    const guides = useRef<Guides | null>(null);
    const animation = useRef(0);
    const focusAnimation=useRef(0),lastPainted=useRef<Board|null>(null),lastFocus=useRef(props.focusVersion);
    const fitKey = mode === "piece" ? `piece-${part}` : mode === "seam" ? `seam-${side}` : mode;

    function measure(node: HTMLCanvasElement, value = view.current) {
        const { layout, part, mode, side, paper } = latest.current;
        return makeBoard(node.clientWidth, node.clientHeight, layout.pieces, { part, mode, side, view: value, paper });
    }

    function centerArea() {
        const node = canvas.current;
        const { target } = latest.current;
        if (!target || !node?.clientWidth || !node.clientHeight) return;
        view.current = areaView(node.clientWidth, node.clientHeight, measure(node, initialView), target.part);
        setZoomed(view.current.zoom > 1);
        draw();
    }

    function userView(value: View) {
        cancelFocus();
        autoFit.current = false;
        view.current = value;
        setZoomed(value.zoom > 1 || Math.abs(value.x) + Math.abs(value.y) > 0.1);
        if (value.zoom === 1 && latest.current.target) latest.current.onReset?.();
        draw();
    }

    function drawFrame() {
            const node = canvas.current;
            if(!node?.clientWidth||!node.clientHeight)return;
            const moving=Boolean(node.closest("[data-divider-dragging],[data-dock-animating]"));
            const { layers, layout, part, selectedId, mode, paper } = latest.current;
            if (stroke.current?.dirty) previewMark();
            const layer = draft.current;
            const rendered = !layer ? layers : stroke.current ? [...layers, layer] :
                layers.map((art) => art.id === layer.id ? layer : art);
            const selected = layer ?? layers.find(({ id }) => id === selectedId);
            const edge = paper && selected ? nearbyEdge(layout.pieces[selected.part], selected) : undefined;
            if(!moving)setWarning(edge);
            const board = measure(node);
            lastPainted.current=board;
            node.dataset.k52BoardMode=mode;node.dataset.k52BoardPart=String(part);node.dataset.k52BoardScale=board.scale.toFixed(5);node.dataset.k52BoardSlots=String(board.slots.length);
            node.dataset.k52BoardGeometry=JSON.stringify(board.slots.map(({piece,x,y})=>({part:piece.index,x:board.x+x*board.scale,y:board.y+y*board.scale,w:piece.size[0]*board.scale,h:piece.size[1]*board.scale})));
            node.dataset.k52BoardArtwork=JSON.stringify(rendered.flatMap(art=>{const slot=board.slots.find(s=>s.piece.index===art.part);return slot?[{part:art.part,x:board.x+(slot.x+art.x)*board.scale,y:board.y+(slot.y+art.y)*board.scale}]:[]}));
            paintBoard(node, layout, board, layer?.part ?? part, rendered, selected, guides.current, mode, paper,moving);
            const button = deleteCorner.current;
            if (button&&!moving) {
                const slot = selected && board.slots.find(s => s.piece.index === selected.part);
                if (!selected?.printSource || !slot || latest.current.tool || !paper) button.hidden = true;
                else {
                    const radians = selected.angle * Math.PI / 180;
                    const x = board.x + (slot.x + selected.x + selected.width/2*Math.cos(radians) + selected.height/2*Math.sin(radians)) * board.scale;
                    const y = board.y + (slot.y + selected.y + selected.width/2*Math.sin(radians) - selected.height/2*Math.cos(radians)) * board.scale;
                    button.hidden = x < -5 || y < -5 || x > node.clientWidth+5 || y > node.clientHeight+5;
                    button.style.left = String(node.offsetLeft + clamp(x, 16, node.clientWidth-16)) + "px";
                    button.style.top = String(node.offsetTop + clamp(y, 16, node.clientHeight-16)) + "px";
                }
            }
    }

    function draw() {
        if(animation.current)return;
        animation.current=requestAnimationFrame(()=>{animation.current=0;drawFrame()});
    }

    useLayoutEffect(() => {
        latest.current = props;
        draw();
    });

    function cancelFocus(){
        if(focusAnimation.current){cancelAnimationFrame(focusAnimation.current);focusAnimation.current=0;view.current=initialView;}
    }
    useLayoutEffect(() => {
        cancelFocus();
        const focused=lastFocus.current!==props.focusVersion;
        lastFocus.current=props.focusVersion;
        const before=lastPainted.current,node=canvas.current;
        const slot=before?.slots.find(item=>item.piece.index===part);
        view.current=initialView;
        setHint("");setZoomed(false);
        if(focused&&mode==="piece"&&node&&before&&slot&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
            const fitted=measure(node,initialView);
            const z=before.scale/fitted.scale;
            const startBoard=measure(node,{x:0,y:0,zoom:z});
            const startView={zoom:z,x:before.x+slot.x*before.scale-startBoard.x,y:before.y+slot.y*before.scale-startBoard.y};
            const start=performance.now();
            const tick=(now:number)=>{
                const t=Math.min(1,(now-start)/280),ease=1-Math.pow(1-t,3);
                view.current={zoom:startView.zoom+(1-startView.zoom)*ease,x:startView.x*(1-ease),y:startView.y*(1-ease)};
                drawFrame();
                if(t<1)focusAnimation.current=requestAnimationFrame(tick);
                else {focusAnimation.current=0;view.current=initialView;}
            };
            view.current=startView;focusAnimation.current=requestAnimationFrame(tick);
        }else draw();
        return ()=>cancelFocus();
    }, [fitKey,props.focusVersion]);

    useLayoutEffect(() => {
        autoFit.current = Boolean(props.target);
        if (props.target) {
            setHint("");
            centerArea();
        } else if (props.tool?.kind === "distress") fit();
    }, [props.target, props.tool?.kind, fitKey]);

    useLayoutEffect(() => {
        if (!hint) return;
        const timer = setTimeout(() => setHint(""), 2400);
        return () => clearTimeout(timer);
    }, [hint]);

    useLayoutEffect(() => {
        const node = canvas.current;
        if (!node) return;
        const dock = node.closest("[data-main-dock]");
        const measureAfterResize = () => {
            if(dock?.matches("[data-divider-dragging],[data-dock-animating]")){
                // ResizeObserver runs before paint. Draw the new scale now,
                // reusing the backing bitmap instead of waiting for release.
                cancelAnimationFrame(animation.current);animation.current=0;
                const target=latest.current.target;
                if(autoFit.current&&target&&node.clientWidth&&node.clientHeight)
                    view.current=areaView(node.clientWidth,node.clientHeight,measure(node,initialView),target.part);
                drawFrame();return;
            }
            if (autoFit.current) centerArea();
            draw();
        };
        const resize = new ResizeObserver(measureAfterResize);
        resize.observe(node);
        dock?.addEventListener("k52-dock-settled", measureAfterResize);
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = node.getBoundingClientRect();
            const point = { x: event.clientX - rect.x, y: event.clientY - rect.y };
            zoom(Math.exp(-event.deltaY * .002), point);
        };
        node.addEventListener("wheel", wheel, { passive: false });
        return () => {
            resize.disconnect();
            dock?.removeEventListener("k52-dock-settled", measureAfterResize);
            node.removeEventListener("wheel", wheel);
            cancelAnimationFrame(animation.current);
            animation.current = 0;
        };
    }, []);

    useLayoutEffect(() => {
        if (canvas.current?.offsetWidth || !pointers.current.size) return;
        pointers.current.clear();
        stroke.current = edit.current = draft.current = pan.current = guides.current = pinching.current = null;
        props.onDraft(props.layers);
    });

    function zoom(factor: number, anchor?: Point) {
        const node = canvas.current;
        if (!node || edit.current || pointers.current.size) return;
        const width = node.clientWidth;
        const height = node.clientHeight;
        const at = anchor ?? { x: width / 2, y: height / 2 };
        userView(anchoredZoom(view.current, width, height, at, at, factor, latest.current.paper));
    }

    function screenPoint(event: PointerEvent<HTMLCanvasElement>): Point {
        const rect = event.currentTarget.getBoundingClientRect();
        return { x: event.clientX - rect.x, y: event.clientY - rect.y };
    }

    function pinchPoints(): Pinch {
        const [a, b] = Array.from(pointers.current.values());
        return { midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.max(distance(a, b), 1) };
    }

    function previewMark() {
        const active = stroke.current;
        if (!active) return;
        active.dirty = false;
        const mark = makeMark(active.tool, active.path, active.slot.piece.index, active.id);
        draft.current = mark;
        latest.current.onDraft([...latest.current.layers, mark]);
    }

    function start(event: PointerEvent<HTMLCanvasElement>) {
        cancelFocus();
        if (event.button !== 0 || pointers.current.size >= 2) return;
        const node = event.currentTarget;
        const screen = screenPoint(event);
        node.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, screen);
        setHint("");
        if (pointers.current.size === 2) {
            stroke.current = null;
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
        const hit = pieceAt(board, point);
        const right = props.paper && !hit && mode === "all" && board.slots.find(slot => slot.piece.index === 1);
        if (right && inside(hood, { x: point.x - right.x - right.piece.size[0] - 7 + hoodWidth/2, y: point.y })) {
            setHint("На капюшоне декор пока недоступен");
        }
        // A tap on another area navigates first. Do not start a row or select an existing layer there.
        if (props.tool?.kind === "rivets" && (props.navigating || !hit || areaOf(hit.piece.index) !== props.target?.part)) {
            pan.current = { pointer: event.pointerId, point: screen, startView: view.current, part: hit?.piece.index, moved: false };
            return;
        }
        if (props.paper && props.tool && hit) {
            const local = vector(point, hit);
            if (isFront(hit.piece) && inside(pocket(hit.piece), local)) {
                setHint("На кармане декор пока недоступен");
                return;
            }
            // Delay the first stud until movement or release so a second finger can start a clean pan.
            stroke.current = { pointer: event.pointerId, slot: hit, board, path: [local], tool: props.tool,
                id: clientId(), dirty: props.tool.kind !== "rivets" };
            if (stroke.current.dirty) draw();
            return;
        }
        const active = props.layers.find(({ id }) => id === props.selectedId);
        const activeSlot = active && board.slots.find(({ piece }) => piece.index === active.part);
        if (!props.tool && active && !active.mark && activeSlot) {
            const relative = vector(point, activeSlot);
            const touch = event.pointerType !== "mouse";
            const reach = clamp(Math.min(active.width, active.height) * board.scale / 3, 6, touch ? 16 : 9);
            const handle = artworkHandles(active, board.scale, Boolean(props.paper && active.printSource)).reduce<{ hit?: Edit["handle"]; best: number }>(
                (result, handle) => {
                    const d = distance(relative, handle.point) * board.scale;
                    return d < result.best ? { hit: handle, best: d } : result;
                }, { best: reach },
            ).hit;
            // A small print can fit entirely inside the corner hit targets at 1×.
            const center = distance(relative, active) * board.scale;
            if (handle && (!props.paper || center > Math.min(5, Math.hypot(active.width, active.height) * board.scale / 3))) {
                edit.current = { pointer: event.pointerId, art: active, board, start: point, handle };
                return;
            }
        }

        const art = !props.tool && props.layers.findLast((art) => {
            const slot = board.slots.find(({ piece }) => piece.index === art.part);
            if (!slot) return false;
            const dx = point.x - slot.x, dy = point.y - slot.y;
            if (art.mark) {
                const tool = art.mark.tool;
                const reach = Math.max(tool.kind === "rivets" ? tool.diameter/2 : tool.width/2, (event.pointerType === "touch" ? 9 : 5) / board.scale);
                return art.mark.stamps.some(p => Math.hypot(dx - art.x - p.x, dy - art.y - p.y) <= reach);
            }
            if (insideArtwork(art, dx, dy)) return true;
            return event.pointerType === "touch" && pieceAt(board, point)?.piece.index === art.part &&
                Math.hypot(dx - art.x, dy - art.y) * board.scale <= 10;
        });
        if (art) {
            props.onSelect(art.part, art.id);
            edit.current = { pointer: event.pointerId, art, board, start: point };
            return;
        }
        if (props.paper && hit && isFront(hit.piece) && inside(pocket(hit.piece), vector(point, hit))) setHint("На кармане декор пока недоступен");
        pan.current = { pointer: event.pointerId, point: screen, startView: view.current, part: pieceAt(board, point, !props.paper || mode !== "all")?.piece.index, moved: false };
    }

    function move(event: PointerEvent<HTMLCanvasElement>) {
        if (!pointers.current.has(event.pointerId)) return;
        const screen = screenPoint(event);
        pointers.current.set(event.pointerId, screen);
        const previousPinch = pinching.current;
        if (previousPinch && pointers.current.size === 2) {
            const next = pinchPoints();
            userView(anchoredZoom(view.current, event.currentTarget.clientWidth, event.currentTarget.clientHeight,
                previousPinch.midpoint, next.midpoint, next.distance / previousPinch.distance, props.paper));
            pinching.current = next;
            return;
        }
        const drawing = stroke.current;
        if (drawing?.pointer === event.pointerId) {
            const { slot, board, path } = drawing;
            const at = { x: (screen.x - board.x) / board.scale, y: (screen.y - board.y) / board.scale };
            const next = vector(at, slot);
            const d = distance(next, path[path.length - 1]);
            if (d * board.scale < 1.5) return;
            if (path.length >= 512 || (drawing.tool.kind === "rivets" && (draft.current?.mark?.stamps.length ?? 0) >= 128)) {
                setHint("Продолжите новым штрихом");
                return;
            }
            if (pieceAt(board, at) !== slot || (isFront(slot.piece) && inside(pocket(slot.piece), next))) {
                setHint("Рисуйте внутри одной детали");
                return;
            }
            path.push(next);
            // Coalesce pointer events on high-refresh phones. Flush the last sample on pointerup.
            drawing.dirty = true;
            draw();
            return;
        }
        const panning = pan.current;
        if (panning?.pointer === event.pointerId) {
            const shift = vector(screen, panning.point);
            panning.moved ||= Math.hypot(shift.x, shift.y) > 4;
            if (panning.moved) {
                const { clientWidth, clientHeight } = event.currentTarget;
                if (props.paper && panning.startView.zoom === 1) return;
                userView(anchoredZoom(panning.startView, clientWidth, clientHeight, panning.point, screen, 1, props.paper));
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
            if (props.paper && isFront(slot.piece) && inside(pocket(slot.piece), relative)) {
                setHint("На кармане декор пока недоступен");
                return;
            }
            if (props.paper) setHint("");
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
        if (stroke.current?.pointer === event.pointerId) {
            if (save && (stroke.current.dirty || !draft.current)) previewMark();
            const next = draft.current;
            stroke.current = draft.current = null;
            if (save && next) props.onAdd?.(next);
            else props.onDraft(props.layers);
            draw();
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
                if (props.tool?.kind === "rivets" && part === undefined) return;
                if (part === undefined || part === props.part && props.mode !== "all") props.onSelect(props.part, null);
                else props.onPickPart(part);
            }
        }
    }

    function fit() {
        cancelFocus();
        autoFit.current = false;
        view.current = initialView;
        setZoomed(false);
        draw();
    }

    const reset = zoomed || mode !== "all";
    const zoomLabel = reset ? "Все лекала" : "Увеличить деталь";
    return <>
        <canvas ref={canvas} className={styles.board} tabIndex={0}
            data-panning={props.navigating || undefined}
            aria-label={props.tool?.kind === "rivets" ? props.navigating || !props.target ?
                "Раскладка лекал. Коснитесь детали для приближения." :
                "Раскладка лекал. Касание ставит заклёпку, движение создаёт ряд. Два пальца перемещают поле." :
                "Раскладка лекал. Стрелки перемещают принт, плюс и минус меняют масштаб."}
            onPointerDown={start} onPointerMove={move}
            onPointerUp={(event) => end(event, true)} onPointerCancel={(event) => end(event, false)}
            onLostPointerCapture={(event) => end(event, false)}
            onKeyDown={(event) => {
                if (["+", "=", "-", "0"].includes(event.key)) {
                    event.preventDefault();
                    if (event.key === "0") { fit(); if (props.target) props.onReset?.(); }
                    else zoom(event.key === "-" ? 1 / 1.35 : 1.35);
                    return;
                }
                const shift = arrows[event.key];
                const selected = props.layers.find(({ id }) => id === props.selectedId);
                if (event.key === "Delete" && selected?.printSource && props.onRemove) {
                    event.preventDefault(); props.onRemove(selected.id); return;
                }
                if (!shift || !selected || edit.current) return;
                event.preventDefault();
                const mm = event.shiftKey ? 10 : 1;
                const [w, h] = layout.pieces[selected.part].size;
                props.onCommit({
                    ...selected, x: clamp(selected.x + shift.x * mm, -400, w + 400),
                    y: clamp(selected.y + shift.y * mm, -400, h + 400),
                });
            }} />
        {props.paper && props.onRemove && <button ref={deleteCorner} type="button" className={styles.deletePrintCorner}
            data-delete-print hidden aria-label="Удалить выбранный принт" title="Удалить принт"
            onPointerDown={event=>event.stopPropagation()}
            onClick={event=>{event.stopPropagation(); if(props.selectedId)props.onRemove?.(props.selectedId);}}><X size={15} strokeWidth={2.5}/></button>}
        {(hint || warning) && <span className={styles.edgeWarning} role="status">{hint || `${warning} рядом · сдвиньте декор`}</span>}
        {!hint && !warning && props.tool?.kind === "rivets" && (props.navigating || !props.target) &&
            <span className={styles.edgeWarning} data-tip role="status">
                {props.navigating ? "Двигайте поле или коснитесь детали" : "Коснитесь нужной детали"}
            </span>}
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
