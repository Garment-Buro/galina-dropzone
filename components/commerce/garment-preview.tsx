import type { ReactNode } from "react";
import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { Skeleton } from "@/components/ui/skeleton";
import { garmentColors, type GarmentDesign, type GarmentModel } from "@/lib/contracts";
import styles from "./commerce.module.css";

function PreviewFrame({ modelId, heading, size, children, caption }: {
  modelId?: string;
  heading: ReactNode;
  size: ReactNode;
  children: ReactNode;
  caption: ReactNode;
}) {
  return (
    <figure className={`dz-grid ${styles.preview}`} data-model={modelId}>
      <div className={styles.previewMeta}>
        <span className="dz-label">{heading}</span>
        <span className="dz-label text-accent">{size}</span>
      </div>
      <div className={styles.previewStage}>
        <div className={styles.previewPhoto}>{children}</div>
      </div>
      <figcaption className="dz-label min-w-0 text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

export function GarmentPreview({ model, design }: { model: GarmentModel; design: GarmentDesign }) {
  const color = garmentColors.find((candidate) => candidate.id === design.color);
  const lightInscription = design.color !== "milk" && design.color !== "sand";
  const caption = `${model.name} · ${color?.name} · ${design.size}`;

  return (
    <PreviewFrame modelId={model.id} heading="Предпросмотр" size={design.size} caption={caption}>
      <GarmentPhoto
        src={model.image}
        alt={caption}
        color={design.color}
        originalColor={model.defaultColor}
        className={styles.previewImage}
      />
      {design.inscription.trim() && <span className={styles.inscription} data-light={lightInscription}>{design.inscription}</span>}
    </PreviewFrame>
  );
}

export function GarmentPreviewSkeleton() {
  return (
    <PreviewFrame
      heading={<Skeleton className="h-[1.4em] w-20" />}
      size={<Skeleton className="h-[1.4em] w-8" />}
      caption={<Skeleton className="h-[1.4em] w-3/5" />}
    >
      <Skeleton className="absolute inset-4 rounded-lg" />
    </PreviewFrame>
  );
}
