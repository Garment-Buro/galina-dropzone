"use client";

import { useLayoutEffect, useRef } from "react";

export function useChatViewport() {
  const pane = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const element = pane.current?.closest<HTMLElement>('[data-page-surface="cabinet"]');
    if (!element) return;
    const resize = () => {
      if (viewport && viewport.scale !== 1) return;
      element.style.setProperty("--chat-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      element.style.setProperty("--chat-viewport-top", `${viewport?.offsetTop ?? 0}px`);
    };

    resize();
    if (viewport) {
      viewport.addEventListener("resize", resize);
      viewport.addEventListener("scroll", resize);
    } else {
      window.addEventListener("resize", resize);
    }
    return () => {
      element.style.removeProperty("--chat-viewport-height");
      element.style.removeProperty("--chat-viewport-top");
      if (viewport) {
        viewport.removeEventListener("resize", resize);
        viewport.removeEventListener("scroll", resize);
      } else {
        window.removeEventListener("resize", resize);
      }
    };
  }, []);

  return pane;
}
