import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { garmentColors, type GarmentDesign, type GarmentModel } from "@/lib/contracts";
import styles from "./commerce.module.css";

export function GarmentPreview({ model, design }: { model: GarmentModel; design: GarmentDesign }) {
  const color = garmentColors.find((candidate) => candidate.id === design.color);
  const lightInscription = design.color !== "milk" && design.color !== "sand";
  const caption = `${model.name} · ${color?.name} · ${design.size}`;

  return (
    <figure className={`dz-grid ${styles.preview}`} data-model={model.id}>
      <div className={styles.previewMeta}>
        <span className="dz-label">Предпросмотр</span>
        <span className="dz-label text-accent">{design.size}</span>
      </div>
      <div className={styles.previewStage}>
        <div className={styles.previewPhoto}>
          <GarmentPhoto
            src={model.image}
            alt={caption}
            color={design.color}
            originalColor={model.defaultColor}
            className={styles.previewImage}
          />
          {design.inscription.trim() && (
            <span
              className={styles.inscription}
              data-light={lightInscription}
            >
              {design.inscription}
            </span>
          )}
        </div>
      </div>
      <figcaption className="dz-label min-w-0 text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}
