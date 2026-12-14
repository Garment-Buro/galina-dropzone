"use client";

import { useRef, useState, type ReactNode } from "react";
import "@fontsource/lobster/400.css";
import "@fontsource/ponomar/400.css";
import "@fontsource/russo-one/400.css";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { LetteringOnGarment, type DraftLettering } from "@/components/storefront/product-lettering";
import productStyles from "@/components/storefront/product-detail.module.css";
import { Skeleton } from "@/components/ui/skeleton";
import { garmentColors, letteringLimit, type GarmentDesign, type GarmentModel, type Lettering } from "@/lib/contracts";
import styles from "./commerce.module.css";

function PreviewFrame({ children, summary, controls }: { children: ReactNode; summary: ReactNode; controls: ReactNode }) {
  return (
    <figure className={`dz-grid ${styles.preview}`}>
      <figcaption className={styles.previewMeta}>{summary}</figcaption>
      <div className={`${productStyles.stage} ${styles.previewStage}`}>{children}</div>
      <div className={styles.previewControls}>{controls}</div>
    </figure>
  );
}

export function GarmentPreview({ model, design, layers, active, onSelect, onChange, onDuplicate, onRemove, disabled }: {
  model: GarmentModel;
  design: Pick<GarmentDesign, "color" | "size">;
  layers: DraftLettering[];
  active?: number;
  disabled: boolean;
  onSelect: (id: number) => void;
  onChange: (id: number, changes: Partial<Lettering>) => void;
  onDuplicate: (layer: DraftLettering) => void;
  onRemove: (id: number) => void;
}) {
  const [zoom, setZoom] = useState(100);
  const art = useRef<HTMLDivElement>(null);
  const color = garmentColors.find((candidate) => candidate.id === design.color);
  const summary = (
    <>
      <span>{model.name}</span>
      <span className="font-mono text-xs text-muted-foreground">{color?.name} · {design.size}</span>
    </>
  );

  return (
    <PreviewFrame summary={summary} controls={
      <label className={styles.zoomLabel}>
        Масштаб
        <input type="range" min={100} max={150} step={5} value={zoom}
          aria-valuetext={`${zoom}%`} onChange={(event) => setZoom(Number(event.target.value))} />
        <span className="font-mono tabular-nums" aria-hidden="true">{zoom}%</span>
      </label>
    }>
      <div className={productStyles.art} data-atelier={model.id === "atelier-collaba"} ref={art} style={{ scale: zoom / 100 }} inert={disabled}>
        <GarmentPhoto detail src={model.image} alt={model.name} color={design.color} originalColor={model.defaultColor}
          className={productStyles.photo} fetchPriority="high" />
        {layers.filter((layer) => layer.text.trim() || layer.id === active).map((layer) => (
          <LetteringOnGarment key={layer.id} layer={layer} active={layer.id === active} art={art}
            onSelect={() => onSelect(layer.id)} onChange={(changes) => onChange(layer.id, changes)}
            onDuplicate={() => onDuplicate(layer)} onRemove={() => onRemove(layer.id)}
            canDuplicate={layers.length < letteringLimit}
          />
        ))}
      </div>
    </PreviewFrame>
  );
}

export function GarmentPreviewSkeleton() {
  return (
    <PreviewFrame summary={<Skeleton className="h-5 w-44" />} controls={<Skeleton className="mx-auto h-5 w-48" />}>
      <Skeleton className="absolute inset-[15%] rounded-xl" />
    </PreviewFrame>
  );
}
