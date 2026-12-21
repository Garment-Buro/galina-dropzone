"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

type Point = { x: number; y: number };
type Frame = Point & { scale: number };
const original: Frame = { x: 0, y: 0, scale: 1 };

function center(pointers: Map<number, Point>) {
  const [a, b] = pointers.values();
  if (!a) return { x: 0, y: 0, distance: 0 };
  if (!b) return { ...a, distance: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(b.x - a.x, b.y - a.y) };
}

function anchoredFrame(from: Point & { frame: Frame }, to: Point, scale: number, rect: DOMRect): Frame {
  const offset = (axis: "x" | "y", length: number) => {
    const midpoint = rect[axis] + length / 2;
    const limit = length * (scale - 1) / 2;
    const value = to[axis] - midpoint - (from[axis] - midpoint - from.frame[axis]) * scale / from.frame.scale;
    return Math.max(-limit, Math.min(limit, value));
  };
  return { scale, x: offset("x", rect.width), y: offset("y", rect.height) };
}

// The stage stays put. Transforming the whole artwork keeps its text layers
// in the same percentage coordinates at every magnification.
export function useProductZoom() {
  const [frame, setFrame] = useState(original);
  const stage = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.cancelable || event.ctrlKey || event.metaKey || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)
        || pointers.current.size) return;
      const before = current.current;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
      const scale = Math.min(4, Math.max(1, before.scale * Math.exp(-event.deltaY * unit * 0.002)));
      // At the minimum, scrolling down over the artwork can still scroll the page.
      if (scale === before.scale) return;
      event.preventDefault();
      const point = { x: event.clientX, y: event.clientY };
      const next = anchoredFrame({ ...point, frame: before }, point, scale, element.getBoundingClientRect());
      current.current = next;
      setFrame(next);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointers.current.size >= 2) return;
    const target = (event.target as Element).closest("button");
    // Let clicks/double clicks on a text field reach the field; a second
    // touch on the same stage may still start a pinch.
    if (target && event.pointerType !== "touch") return;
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
    if (!active.has(event.pointerId)) return;
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const from = start.current;
    const to = center(active);
    const scale = Math.min(4, Math.max(1, from.frame.scale * (from.distance ? to.distance / from.distance : 1)));
    if (scale === 1 && current.current.scale === 1) return;
    // Keep the artwork under the pinch midpoint, including after a pinch becomes a pan.
    apply(anchoredFrame(from, to, scale, event.currentTarget.getBoundingClientRect()));
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    if (pointers.current.size) start.current = { ...center(pointers.current), frame: current.current };
    else setDragging(false);
  }

  return {
    stage,
    reset,
    style: { transform: `translate(${frame.x}px, ${frame.y}px) scale(${frame.scale})` },
    events: {
      "data-zoomed": frame.scale > 1,
      "data-dragging": dragging,
      onPointerDownCapture: begin,
      onPointerMoveCapture: move,
      onPointerUpCapture: finish,
      onPointerCancelCapture: finish,
      onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
        // A text field may lose its implicit capture when the stage takes
        // ownership of the pinch; that is not the end of the pointer.
        if (event.target === event.currentTarget) finish(event);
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
