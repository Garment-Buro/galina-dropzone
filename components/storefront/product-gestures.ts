"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

type Point = { x: number; y: number };
type Frame = Point & { scale: number };
const original: Frame = { x: 0, y: 0, scale: 1 };

function center(pointers: Map<number, Point>) {
  const [a, b = a] = pointers.values();
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(b.x - a.x, b.y - a.y) };
}

// The stage stays put. Transforming the whole artwork keeps its text layers
// in the same percentage coordinates at every magnification.
export function useProductZoom() {
  const [frame, setFrame] = useState(original);
  const pointers = useRef(new Map<number, Point>());
  const current = useRef(original);
  const start = useRef({ frame: original, x: 0, y: 0, distance: 0 });
  const [dragging, setDragging] = useState(false);

  function apply(next: Frame) {
    current.current = next;
    setFrame(next);
  }

  function reset() {
    pointers.current.clear();
    setDragging(false);
    apply(original);
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    const target = (event.target as Element).closest("button");
    if (target && !target.hasAttribute("data-layer-drag")) return;
    const active = pointers.current;
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    start.current = { ...center(active), frame: current.current };
    // One finger on a layer edits it. A second finger takes both pointers
    // over to the stage, cancelling the layer drag without moving the print.
    if (target && active.size === 1) return;
    for (const id of active.keys()) event.currentTarget.setPointerCapture(id);
    if (active.size > 1) event.stopPropagation();
    setDragging(true);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current;
    if (!active.has(event.pointerId) || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const from = start.current;
    const to = center(active);
    const scale = Math.min(4, Math.max(1, from.frame.scale * (from.distance ? to.distance / from.distance : 1)));
    if (scale === 1 && current.current.scale === 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const offset = (axis: "x" | "y", length: number) => {
      const midpoint = rect[axis] + length / 2;
      const limit = length * (scale - 1) / 2;
      // Anchor the zoom to the point under the pinch, even when panning.
      const value = to[axis] - midpoint - (from[axis] - midpoint - from.frame[axis]) * scale / from.frame.scale;
      return Math.max(-limit, Math.min(limit, value));
    };
    apply({ scale, x: offset("x", rect.width), y: offset("y", rect.height) });
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    if (pointers.current.size) start.current = { ...center(pointers.current), frame: current.current };
    else setDragging(false);
  }

  return {
    reset,
    zoomed: frame.scale > 1,
    toggle: () => frame.scale > 1 ? reset() : apply({ ...original, scale: 2 }),
    style: { transform: `translate(${frame.x}px, ${frame.y}px) scale(${frame.scale})` },
    events: {
      "data-zoomed": frame.scale > 1,
      "data-dragging": dragging,
      onPointerDownCapture: begin,
      onPointerMoveCapture: move,
      onPointerUpCapture: finish,
      onPointerCancelCapture: finish,
    },
  };
}

export function usePurchaseSheet(buy: () => void) {
  const [raised, setRaised] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    drag.current = null;
    if (!window.matchMedia("(max-width: 767px), (pointer: coarse) and (max-height: 500px)").matches) return;
    const control = (event.target as Element).closest("a, button");
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    (control ?? event.currentTarget).setPointerCapture(event.pointerId);
  }

  function track(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.hypot(dx, dy) >= 10) start.moved = true;
    const bar = event.currentTarget;
    if (event.type === "pointermove") {
      if (start.moved) {
        bar.dataset.dragging = "true";
        bar.style.setProperty("--drag-y", Math.max(-96, Math.min(dy, raised ? 96 : 12)) + "px");
      }
      return;
    }
    bar.style.removeProperty("--drag-y");
    delete bar.dataset.dragging;
    // Keep 'moved' through the compatibility click after pointerup.
    start.id = -1;
    if (event.type !== "pointerup" || Math.abs(dy) < 34 || Math.abs(dy) <= Math.abs(dx)) return;
    if (dy < 0 && raised) buy();
    else setRaised(dy < 0);
  }

  return {
    raised, setRaised,
    events: {
      onPointerDown: begin, onPointerMove: track, onPointerUp: track, onPointerCancel: track,
      onClickCapture(event: React.MouseEvent<HTMLDivElement>) {
        if (event.detail && drag.current?.moved) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}

// A software keyboard can shrink visualViewport without resizing 100dvh.
export function useProductViewport(editing: boolean) {
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = page.current;
    const viewport = window.visualViewport;
    if (!viewport || !element || !editing) return;
    const sync = () => {
      if (viewport.scale !== 1) return;
      element.style.setProperty("--visible-height", viewport.height + "px");
      element.style.setProperty("--visible-top", viewport.offsetTop + "px");
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      element.style.removeProperty("--visible-height");
      element.style.removeProperty("--visible-top");
    };
  }, [editing]);
  return page;
}
