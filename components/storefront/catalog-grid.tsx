import Image from "next/image";
import { ProductLink } from "@/components/storefront/product-link";
import { ModelPickerLink } from "@/components/gb-constructor/ModelPicker";
import { catalog } from "@/lib/catalog";
import { routes, type Product } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import { CatalogHeader } from "./catalog-header";
import { StorefrontIcon } from "./storefront-icon";
import styles from "./storefront.module.css";

const homeTileSlugs = new Set([
  "rhinestone-denim",
  "cropped-zip-hoodie",
  "workwear-jacket",
  "drop-shoulder-hoodie",
  "quarter-zip",
]);
const homeProducts = catalog.filter(({ slug }) => homeTileSlugs.has(slug));
const homeTileImageSizes = "(width < 640px) 33vw, (width < 1184px) 19vw, 160px";

function CatalogProductTile({ product }: { product: Product }) {
  const imageBase = `/storefront/catalog/${product.slug}`;

  return (
    <li className={styles.catalogTile}>
      <ProductLink href={routes.product(product.slug)} className={styles.tileLink} data-product={product.slug} prefetch={false}>
        <span className={styles.tilePreview}>
          <picture className={styles.tileArt}>
            <source
              type="image/webp"
              srcSet={`${imageBase}-400.webp 400w, ${imageBase}-800.webp 800w`}
              sizes={homeTileImageSizes}
            />
            <Image
              src={product.image}
              alt=""
              fill
              loading="eager"
              unoptimized
            />
          </picture>
        </span>
        <span className={styles.tileCaption}>
          <span className={styles.tileName}>{product.name}</span>
          <span className={styles.tilePrice}>{formatMoney(product.price)}</span>
        </span>
      </ProductLink>
    </li>
  );
}

export function CatalogGrid() {
  return (
    <section className={styles.catalog} aria-labelledby="catalog-title">
      <CatalogHeader count={homeProducts.length} />
      <ul className={styles.catalogGrid}>
        <li className={`${styles.catalogTile} ${styles.catalogCreateTile}`}>
          <ModelPickerLink className={`${styles.tileLink} ${styles.createTile}`}>
            <StorefrontIcon name="catalog-plus" />
            <span>Создать вещь</span>
          </ModelPickerLink>
        </li>
        {homeProducts.map((product) => <CatalogProductTile key={product.slug} product={product} />)}
      </ul>
    </section>
  );
}
