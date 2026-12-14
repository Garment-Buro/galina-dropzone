"use client";

import type { ComponentProps, SyntheticEvent } from "react";
import { useRef, useState } from "react";
import { models } from "@/lib/catalog";
import { garmentColors, type GarmentColor } from "@/lib/contracts";
import { cn } from "@/lib/utils";

function recolor(image: HTMLImageElement, canvas: HTMLCanvasElement, hex: string) {
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context || canvas.width === 0 || canvas.height === 0) return false;

  context.drawImage(image, 0, 0);
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;
  const luminance = (offset: number) =>
    0.2126 * pixels[offset] + 0.7152 * pixels[offset + 1] + 0.0722 * pixels[offset + 2];
  let totalLuminance = 0;
  let totalOpacity = 0;

  for (let offset = 0; offset < pixels.length; offset += 4) {
    const opacity = pixels[offset + 3] / 255;
    totalLuminance += luminance(offset) * opacity;
    totalOpacity += opacity;
  }

  if (!totalOpacity) return false;
  const average = totalLuminance / totalOpacity;
  const target = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));

  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset + 3] === 0) continue;
    const shade = luminance(offset) - average;
    for (let channel = 0; channel < target.length; channel += 1) {
      const base = target[channel];
      const contrast = shade < 0 ? Math.min(1.12, base / 45) : Math.min(0.95, (255 - base) / 155);
      pixels[offset + channel] = base + shade * contrast;
    }
  }

  context.putImageData(imageData, 0, 0);
  return true;
}

type PhotoProps = Omit<ComponentProps<"img">, "color"> & {
  src: string;
  alt: string;
  color: GarmentColor;
  originalColor: GarmentColor;
  detail?: boolean;
};

// Saved carts and orders still identify catalog models by their original PNG paths.
function photoSource(src: string, detail: boolean) {
  const model = models.find((entry) => entry.image === src);
  if (!model) return src;
  if (model.id === "atelier-collaba") return "/storefront/product/atelier-source.webp";
  return `/storefront/catalog/${model.id}-${detail ? 800 : 400}.webp`;
}

export function GarmentPhoto({ color, originalColor, src, detail = false, ...props }: PhotoProps) {
  const image = photoSource(src, detail);
  const tint = garmentColors.find((candidate) => candidate.id === color)?.hex;
  if (color === originalColor || !tint) {
    return <img {...props} src={image} />;
  }
  return <TintedPhoto key={`${image}:${color}`} {...props} src={image} tint={tint} />;
}

function TintedPhoto({
  tint,
  onLoad,
  className,
  ...props
}: Omit<PhotoProps, "color" | "originalColor" | "detail"> & { tint: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  function paint(event: SyntheticEvent<HTMLImageElement>) {
    onLoad?.(event);
    if (canvas.current) {
      // The fallback keeps the original accessible if a browser blocks pixel access.
      try {
        setReady(recolor(event.currentTarget, canvas.current, tint));
      } catch {
        setReady(false);
      }
    }
  }

  return (
    <>
      <img {...props} onLoad={paint} className={cn(className, ready && "opacity-0")} />
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={cn(className, "pointer-events-none", !ready && "hidden")}
      />
    </>
  );
}
