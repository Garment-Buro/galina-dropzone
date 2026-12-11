"use client";

import { useRef, useState, type MouseEvent, type PointerEvent } from "react";

type Preview = { index: number; offset: number };
type Gesture = {
  id: number;
  x: number;
  y: number;
  index: number;
  firstCenter: number;
  step: number;
  count: number;
  dragging: boolean;
};
const dragThreshold = 4;

function project(gesture: Gesture, x: number): Preview {
  // The anchors can have a gap between them. Measure their centers and ignore pointer Y.
  const offset = Math.min(gesture.count - 1, Math.max(0, (x - gesture.firstCenter) / gesture.step));
  return { index: Math.round(offset), offset };
}

export function useSegmentedNavigation<T extends HTMLElement>(activeIndex: number, onSelect: (index: number) => void) {
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<{ previous: number; next: number } | null>(null);

  if (pending && pending.previous !== activeIndex) setPending(null);
  const selectedIndex = pending?.previous === activeIndex ? pending.next : activeIndex;

  function onPointerDown(event: PointerEvent<T>) {
    if (!event.isPrimary || gesture.current) return;
    suppressClick.current = false;
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[data-segment]");
    if (!link || !event.currentTarget.contains(link)) return;
    const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>("a[data-segment]"));
    if (links.length < 2) return;
    const first = links[0].getBoundingClientRect();
    const last = links[links.length - 1].getBoundingClientRect();
    const firstCenter = first.left + first.width / 2;
    const step = (last.left + last.width / 2 - firstCenter) / (links.length - 1);
    if (!step) return;

    gesture.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, index: links.indexOf(link),
      firstCenter, step, count: links.length, dragging: false,
    };
    // Keep an ordinary tap on its original anchor, even with pointer capture.
    if (event.isTrusted) link.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<T>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    if (!start.dragging && Math.abs(event.clientX - start.x) < dragThreshold) return;
    start.dragging = true;
    const next = project(start, event.clientX);
    setPreview((current) => current?.offset === next.offset ? current : next);
  }

  function onPointerUp(event: PointerEvent<T>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    gesture.current = null;
    const { index } = project(start, event.clientX);
    const dragged = start.dragging || Math.abs(event.clientX - start.x) >= dragThreshold;
    suppressClick.current = dragged || index !== start.index || Math.abs(event.clientY - start.y) >= dragThreshold;
    setPreview(null);
    if (!dragged || index === activeIndex) return;
    setPending({ previous: activeIndex, next: index });
    onSelect(index);
  }

  function cancel(event: PointerEvent<T>) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    suppressClick.current = true;
    setPreview(null);
  }

  function onClickCapture(event: MouseEvent<T>) {
    if (event.detail === 0 || !suppressClick.current) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    offset: preview?.offset ?? Math.max(0, selectedIndex),
    highlightedIndex: preview?.index ?? selectedIndex,
    dragging: preview !== null,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp, onClickCapture,
      onPointerCancel: cancel, onLostPointerCapture: cancel,
    },
  };
}
