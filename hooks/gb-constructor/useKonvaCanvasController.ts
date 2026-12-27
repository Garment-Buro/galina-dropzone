"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { KonvaCanvasProps, PlacedHardware } from "@/lib/gb-constructor/types";
import {
    CANVAS_SIZE,
    CONSTRUCTOR_WORK_CONTENT_RATIO,
    DEFAULT_CONSTRUCTOR_MODEL_BOUNDS,
} from "@/lib/gb-constructor/constants";
import { fitCamera, moveCamera, project, type Camera, type Point } from "@/lib/gb-constructor/utils/camera";

type Drag = {
    start: Point;
    camera: Camera;
    target?: PlacedHardware;
    selected?: PlacedHardware;
    action: "pan" | "move" | "rotate" | "delete";
    moved: boolean;
    pinch?: ReturnType<typeof pinch>;
};

const angle = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
const pinch = ([a, b]: Point[]) => ({
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    angle: angle(a, b),
});

export function useKonvaCanvasController({
    selectedModel,
    modelBounds = DEFAULT_CONSTRUCTOR_MODEL_BOUNDS,
    canvasPixelSize = { width: CANVAS_SIZE, height: CANVAS_SIZE },
    bottomInset = 0,
    placedItems,
    hardwareMap,
    selectedHardwareUid,
    onSelectHardware,
    onEditText,
    onUpdateItem,
    getHardwareScaleLimits,
    onCanvasInteraction,
    onViewportChange,
}: KonvaCanvasProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const pointers = useRef(new Map<number, Point>());
    const drag = useRef<Drag | null>(null);
    const cancelDelete = useRef(false);
    const pendingTextEdit = useRef<string | null>(null);
    const lastTap = useRef<{ uid: string; time: number; point: Point } | null>(null);
    const [viewport, setViewport] = useState({ width: 0, height: 0, left: 0, top: 0 });
    const [view, setView] = useState<Camera | null>(null);
    const screenCenter = {
        x: Math.max(1, viewport.width) / 2,
        y: Math.max(1, viewport.height - bottomInset) / 2,
    };
    const fit = fitCamera(modelBounds, screenCenter, CONSTRUCTOR_WORK_CONTENT_RATIO);
    const camera = view ? { center: view.center, scale: Math.max(view.scale, fit.scale) } : fit;
    const stagePos = project(camera, screenCenter, { x: 0, y: 0 });
    const gridOrigin = project(camera, screenCenter, fit.center);
    // The dot layer starts at the workspace edge. Translate in unscaled pixels
    // so the fitted model centre tracks the same point during a pinch or pan.
    const zoom = camera.scale / fit.scale;
    const dotsX = (viewport.left + gridOrigin.x) / zoom - (viewport.left + screenCenter.x);
    const dotsY = (viewport.top + gridOrigin.y) / zoom - (viewport.top + screenCenter.y);
    const selected = placedItems.find(item => item.uid === selectedHardwareUid);

    function cancelGesture() {
        pointers.current.clear();
        pendingTextEdit.current = null;
        lastTap.current = null;
        drag.current = null;
        cancelDelete.current = true;
    }

    useLayoutEffect(() => {
        const node = containerRef.current!;
        const measure = () => {
            const { left, top } = node.getBoundingClientRect();
            setViewport({ width: node.clientWidth, height: node.clientHeight, left, top });
        };
        const observer = new ResizeObserver(measure);
        observer.observe(node);
        measure();
        window.addEventListener("blur", cancelGesture);
        document.addEventListener("visibilitychange", cancelGesture);
        return () => {
            observer.disconnect();
            window.removeEventListener("blur", cancelGesture);
            document.removeEventListener("visibilitychange", cancelGesture);
        };
    }, []);

    useLayoutEffect(() => {
        setView(null);
        cancelGesture();
    }, [selectedModel?.id]);

    const previousItems = useRef(placedItems);
    useLayoutEffect(() => {
        const previous = previousItems.current;
        previousItems.current = placedItems;
        if (!view || !selected || previous.some(item => item.uid === selected.uid)) return;
        // A newly placed decoration can be outside the visible crop.
        const { x, y } = project(camera, screenCenter, selected);
        if (x < 52 || x > 2 * screenCenter.x - 52 || y < 72 || y > 2 * screenCenter.y - 72) {
            setView({ center: { x: selected.x, y: selected.y }, scale: camera.scale });
        }
    }, [placedItems, selected, camera, screenCenter, view]);

    useEffect(() => {
        if (viewport.width) onViewportChange?.({ stagePos, stageScale: camera.scale, ...viewport });
    }, [onViewportChange, stagePos.x, stagePos.y, camera.scale, viewport]);

    function transformItem(item: PlacedHardware, ratio: number, degrees = 0) {
        const hardware = hardwareMap[item.variantId];
        if (!hardware) return;
        const limits = getHardwareScaleLimits?.(item, hardware) ?? { min: 0.25, max: 4 };
        onUpdateItem(item.uid, {
            scale: Math.min(limits.max, Math.max(limits.min, item.scale * ratio)),
            rotation: (item.rotation ?? 0) + degrees,
        });
    }

    const wheel = useEffectEvent((event: WheelEvent) => {
        if (!selectedModel || !event.deltaY) return;
        event.preventDefault();
        if (pointers.current.size) return;
        const ratio = event.deltaY < 0 ? 1.1 : 1 / 1.1;
        if (selected) {
            transformItem(selected, ratio);
            return;
        }
        const rect = containerRef.current!.getBoundingClientRect();
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        onCanvasInteraction?.();
        setView(current => moveCamera(current ?? fit, screenCenter, modelBounds, point, point, ratio, CONSTRUCTOR_WORK_CONTENT_RATIO));
    });

    useEffect(() => {
        // React's passive wheel handler cannot prevent browser zoom on trackpads.
        const node = containerRef.current!;
        const handle = (event: WheelEvent) => wheel(event);
        node.addEventListener("wheel", handle, { passive: false });
        return () => node.removeEventListener("wheel", handle);
    }, []);

    function pointInCanvas(event: PointerEvent<HTMLDivElement>) {
        const rect = event.currentTarget.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
        pendingTextEdit.current = null;
        if (!selectedModel || event.button !== 0) return;
        const node = event.target as Element;
        const remove = node.closest("[data-remove]");
        const decoration = node.closest<HTMLElement>("[data-hardware-uid]");
        const target = placedItems.find(item => item.uid === decoration?.dataset.hardwareUid);
        const point = pointInCanvas(event);
        const contacts = pointers.current;
        // Captured clicks are retargeted to this element. Preserve the button's
        // native click and keep double taps on a layer out of the camera reset.
        (remove ?? decoration ?? event.currentTarget).setPointerCapture(event.pointerId);
        contacts.set(event.pointerId, point);
        if (contacts.size === 1) {
            cancelDelete.current = false;
            drag.current = {
                start: point, camera, target, selected, moved: false,
                action: remove ? "delete" : node.closest("[data-rotate]") ? "rotate"
                    : selected ? "move" : "pan",
            };
            return;
        }

        // Snapshot the selection from BEFORE the first finger went down. Touching
        // a decoration with either finger of a pinch must never select it.
        cancelDelete.current = true;
        const gesture = drag.current;
        if (!gesture || contacts.size !== 2) {
            drag.current = null;
            return;
        }
        gesture.camera = camera;
        gesture.pinch = pinch([...contacts.values()]);
        if (gesture.selected) gesture.selected = placedItems.find(item => item.uid === gesture.selected?.uid);
        if (!gesture.selected) onCanvasInteraction?.();
    }

    function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
        const gesture = drag.current;
        const contacts = pointers.current;
        if (!gesture || !contacts.has(event.pointerId)) return;
        const point = pointInCanvas(event);
        contacts.set(event.pointerId, point);
        const { start, selected: item, action, pinch: initial } = gesture;
        if (initial) {
            const current = pinch([...contacts.values()]);
            const ratio = current.distance / initial.distance;
            if (item) transformItem(item, ratio, current.angle - initial.angle);
            else setView(moveCamera(gesture.camera, screenCenter, modelBounds, initial.center, current.center, ratio, CONSTRUCTOR_WORK_CONTENT_RATIO));
            return;
        }

        const dx = point.x - start.x, dy = point.y - start.y;
        if (!gesture.moved) {
            if (Math.hypot(dx, dy) < (event.pointerType === "touch" ? 6 : 2)) return;
            gesture.moved = true;
            cancelDelete.current = true;
            if (action === "pan") onCanvasInteraction?.();
        }
        if (action === "pan") {
            setView(moveCamera(gesture.camera, screenCenter, modelBounds, start, point, 1, CONSTRUCTOR_WORK_CONTENT_RATIO));
        } else if (item && action === "move") {
            onUpdateItem(item.uid, {
                x: Math.max(0, Math.min(canvasPixelSize.width, item.x + dx / gesture.camera.scale)),
                y: Math.max(0, Math.min(canvasPixelSize.height, item.y + dy / gesture.camera.scale)),
            });
        } else if (item && action === "rotate") {
            const center = project(gesture.camera, screenCenter, item);
            onUpdateItem(item.uid, { rotation: (item.rotation ?? 0) + angle(center, point) - angle(center, start) });
        }
    }

    function finishPointer(event: PointerEvent<HTMLDivElement>) {
        if (!pointers.current.delete(event.pointerId)) return;
        const gesture = drag.current;
        drag.current = null;
        const previous = lastTap.current;
        lastTap.current = null;
        if (event.type !== "pointerup") {
            cancelDelete.current = true;
            return;
        }
        // Only a completed single tap changes selection. Never resume a drag
        // with the remaining finger when a pinch ends.
        if (!gesture || gesture.pinch || gesture.moved || gesture.action === "delete") return;
        onSelectHardware(gesture.target?.uid ?? null);
        if (!gesture.target) {
            onCanvasInteraction?.();
            return;
        }
        if (event.pointerType !== "touch" || gesture.action === "rotate" || !hardwareMap[gesture.target.variantId]?.text) return;
        const { uid } = gesture.target;
        const point = gesture.start;
        if (previous?.uid === uid && selectedHardwareUid === uid && event.timeStamp - previous.time <= 350
            && Math.hypot(point.x - previous.point.x, point.y - previous.point.y) <= 24) {
            pendingTextEdit.current = uid;
        } else {
            lastTap.current = { uid, time: event.timeStamp, point };
        }
    }

    // A touch produces a compatibility click after pointerup. Opening the
    // dialog earlier lets that click land on the dialog and blur its input.
    function handleClick() {
        const uid = pendingTextEdit.current;
        pendingTextEdit.current = null;
        if (uid) onEditText?.(uid);
    }

    return {
        containerRef,
        handleClick,
        stagePos,
        stageScale: camera.scale,
        gridOrigin,
        dotsX, dotsY, zoom,
        cancelDelete,
        handlePointerDown,
        handlePointerMove,
        finishPointer,
        resetCamera: () => setView(null),
    };
}
