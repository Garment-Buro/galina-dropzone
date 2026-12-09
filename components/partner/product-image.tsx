import { GarmentPhoto } from "@/components/commerce/garment-photo";
import { getModel } from "@/lib/catalog";
import type { PartnerItem } from "@/lib/contracts";
import styles from "./cabinet.module.css";

export function CabinetProductImage({ item }: { item: PartnerItem }) {
  return (
    <span className={styles.productImage}>
      <GarmentPhoto
        src={item.image} alt="" color={item.color}
        originalColor={getModel(item.modelId)?.defaultColor ?? item.color}
        className={styles.productPhoto} loading="lazy"
      />
    </span>
  );
}
