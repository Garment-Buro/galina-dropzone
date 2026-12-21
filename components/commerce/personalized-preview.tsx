"use client";

import { useLayoutEffect, useState } from "react";
import type { FieldBox, FieldStyles, Product, PurchaseFit, Size } from "@/lib/contracts";
import { constructorPreview } from "@/lib/gb-constructor/snapshot";

export type PersonalizedPreviewState = { busy: boolean; error?: string; image?: string; boxes?: Record<string, FieldBox> };
type Side = "front" | "back";
type Preview = { payload: string; front: string; back: string; flat?: string; flatBack?: string; boxes?: Record<string, FieldBox> };

export function PersonalizedPreview({ product, fields, fieldStyles, size, fit, side, look, className, onStateChange }: {
  product: Product; fields: Record<string, string>; fieldStyles?: FieldStyles; size: Size; fit?: PurchaseFit; side: Side;
  look?: boolean; className?: string; onStateChange: (state: PersonalizedPreviewState) => void;
}) {
  const revision = product.constructorDesignId!;
  const payload = JSON.stringify({ slug: product.slug, revision, fields, fieldStyles, size, fit, look });
  const [images, setImages] = useState<Preview>();
  const [loaded, setLoaded] = useState<{ payload: string; src: string; side: Side }>();
  const [failure, setFailure] = useState<string>();

  useLayoutEffect(() => {
    // Invalidate the previous purchase before a tap can submit the new text.
    onStateChange({ busy: true });
    setFailure(undefined);
    setImages(undefined);
    const operation = new AbortController();
    const { signal } = operation;
    const timeout = setTimeout(() => operation.abort("timeout"), 20_000);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/design/preview", {
          method: "POST", body: payload, headers: { "Content-Type": "application/json" }, signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Проверьте надпись.");
        if (!signal.aborted) setImages({ ...result, payload });
      } catch (reason) {
        if (signal.aborted && signal.reason !== "timeout") return;
        const error = reason instanceof Error && !(reason instanceof TypeError || reason instanceof SyntaxError)
          ? reason.message : "Не удалось создать превью.";
        setFailure(error);
        onStateChange({ busy: false, error });
      } finally {
        clearTimeout(timeout);
      }
    }, 250);
    return () => { clearTimeout(timer); clearTimeout(timeout); operation.abort(); };
  }, [payload, onStateChange]);

  useLayoutEffect(() => {
    if (!images || images.payload !== payload) return;
    // Turning the item only changes the image. A failed manifest request
    // stays visible until a retry or a change to the actual design.
    onStateChange({ busy: true });
    setFailure(undefined);
    const src = images[side];
    const cover = product.coverSide === "back" ? images.flatBack ?? images.back : images.flat ?? images.front;
    // The preview API returns URLs. The actual render happens on GET, which
    // can still fail. Decode both the visible side and the cart cover first.
    const probes = [...new Set([src, cover])].map(url => {
      const probe = new Image();
      probe.src = url;
      return probe;
    });
    let active = true;
    const failed = () => {
      if (!active) return;
      active = false;
      const error = "Не удалось загрузить изображение вещи.";
      setFailure(error);
      onStateChange({ busy: false, error });
    };
    const timeout = setTimeout(failed, 20_000);
    void Promise.all(probes.map(probe => probe.decode())).then(() => {
      if (!active) return;
      setLoaded({ payload, src, side });
      onStateChange({ busy: false, image: cover, boxes: images.boxes });
    }, failed).finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      for (const probe of probes) if (!probe.complete) probe.removeAttribute("src");
    };
  }, [images, payload, side, product.coverSide, onStateChange]);

  return <img className={className} src={loaded?.side === side ? loaded.src : constructorPreview(revision, side)}
    alt={product.name + (side === "back" ? ", вид сзади" : ", вид спереди")}
    aria-busy={!failure && (loaded?.payload !== payload || loaded.side !== side)} />;
}
