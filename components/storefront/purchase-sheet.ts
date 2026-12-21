"use client";

import type { ProductCartIntent } from "../commerce/product-cart-handoff";
import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

const mobileSheet = "(max-width: 767px), (pointer: coarse) and (max-height: 500px)";
const dragSlop = 8;
const snapDistance = 34;
type Drag = {
  id: number;
  x: number;
  y: number;
  reveal: number;
  expanded: boolean;
  axis: "horizontal" | "vertical" | null;
};

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

export function usePurchaseSheet(buy: (handoff: ProductCartIntent) => Promise<boolean>) {
  const [raised, setRaised] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const maxReveal = useRef(0);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const activeHandoff = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const bar = barRef.current;
    const details = detailsRef.current;
    const content = contentRef.current;
    const page = bar?.closest("main");
    if (!bar || !details || !content || !page) return;
    const mobile = window.matchMedia(mobileSheet);

    function sync() {
      if (!bar || !details || !content || !page) return;
      if (!mobile.matches) {
        drag.current = null;
        activeHandoff.current?.();
        delete bar.dataset.dragging;
        bar.style.removeProperty("--sheet-drag-reveal");
        bar.style.removeProperty("--sheet-cart-lead");
        bar.style.removeProperty("--sheet-content-height");
        page.style.removeProperty("--sheet-compact-height");
        return;
      }
      // The detail content stays mounted and measured at its natural size,
      // including while it is clipped to zero. Reserve only the stable
      // compact bar in the layout so the product preview never gets pushed.
      const style = getComputedStyle(bar);
      const basePadding = Number.parseFloat(style.getPropertyValue("--sheet-base-padding")) || 0;
      const lead = Math.max(0, Number.parseFloat(style.paddingBlockStart) - basePadding);
      const compact = Math.round(bar.getBoundingClientRect().height - details.getBoundingClientRect().height - lead);
      if (compact > 0) page.style.setProperty("--sheet-compact-height", compact + "px");
      const limit = Math.max(0, Math.min(page.clientHeight * 0.55, page.clientHeight - compact - 12));
      const height = Math.min(content.offsetHeight, Math.floor(limit));
      maxReveal.current = height;
      const contentHeight = height + "px";
      if (bar.style.getPropertyValue("--sheet-content-height") !== contentHeight) {
        bar.style.setProperty("--sheet-content-height", contentHeight);
      }
    }

    const observer = new ResizeObserver(sync);
    observer.observe(bar);
    observer.observe(content);
    observer.observe(page);
    mobile.addEventListener("change", sync);
    sync();
    return () => {
      observer.disconnect();
      activeHandoff.current?.();
      drag.current = null;
      mobile.removeEventListener("change", sync);
      bar.style.removeProperty("--sheet-content-height");
      page.style.removeProperty("--sheet-compact-height");
    };
  }, []);

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || !window.matchMedia(mobileSheet).matches) return;
    drag.current = null;
    suppressClick.current = false;
    if (activeHandoff.current) return;
    const target = event.target as Element;
    const handle = target.closest<HTMLElement>("[data-cart-drag-handle]");
    if (!handle && target.closest("a, button, input, select, textarea, label, [contenteditable], [data-slot='product-customization-controls'], #product-description")) return;
    const details = detailsRef.current;
    if (!details) return;
    drag.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      reveal: details.getBoundingClientRect().height, expanded: raised, axis: null,
    };
    (handle ?? event.currentTarget).setPointerCapture(event.pointerId);
  }

  function track(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= dragSlop) {
      start.axis = Math.abs(dy) > Math.abs(dx) ? "vertical" : "horizontal";
      suppressClick.current = true;
    }
    if (start.axis !== "vertical") return;
    const bar = event.currentTarget;
    bar.dataset.dragging = "true";
    const requested = start.reveal - dy;
    bar.style.setProperty("--sheet-drag-reveal", clamp(requested, maxReveal.current) + "px");
    if (start.expanded) {
      // The leading edge follows a small amount of the second swipe. Carry
      // that exact edge into the cart instead of starting again at the floor.
      bar.style.setProperty("--sheet-cart-lead", clamp((requested - maxReveal.current) * 0.45, 28) + "px");
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = null;
    const bar = event.currentTarget;
    if (start.axis === "vertical") {
      // Commit the last dragged geometry before CSS transitions back to the
      // selected snap point. Removing a translate and expanding at once used
      // to jump to a different position underneath the finger.
      const releaseHeight = bar.getBoundingClientRect().height;
      delete bar.dataset.dragging;
      bar.style.removeProperty("--sheet-drag-reveal");

      const dy = event.clientY - start.y;
      if (event.type === "pointerup" && Math.abs(dy) >= snapDistance) {
        if (dy < 0 && start.expanded) {
          const release = () => {
            if (activeHandoff.current !== release) return;
            activeHandoff.current = null;
            bar.style.removeProperty("--sheet-cart-lead");
          };
          activeHandoff.current = release;
          void buy({
            height: releaseHeight,
            finish: release,
            isActive: () => activeHandoff.current === release && bar.isConnected,
          }).then(accepted => {
            if (!accepted) release();
          }, release);
          return;
        }
        setRaised(dy < 0);
      }
      bar.style.removeProperty("--sheet-cart-lead");
    }
  }

  return {
    raised, setRaised, barRef, detailsRef, contentRef,
    events: {
      onPointerDown: begin, onPointerMove: track, onPointerUp: finish,
      onPointerCancel: finish, onLostPointerCapture: finish,
      onClickCapture(event: MouseEvent<HTMLDivElement>) {
        if (event.detail && suppressClick.current) {
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}
