import Image from "next/image";
import Link from "next/link";
import { catalog } from "@/lib/catalog";
import { routes } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import styles from "./storefront.module.css";

export function CatalogGrid() {
  return (
    <section id="catalog" className={styles.catalog} aria-labelledby="catalog-title">
      <div className={styles.catalogHeader}>
        <h2 id="catalog-title" className={styles.catalogTitle}>Все <span>({catalog.length})</span></h2>
        <Link href={routes.cart} scroll={false} className={styles.bag} aria-label="Корзина">
          <Image src="/storefront/bag.png" alt="" width={30} height={30} />
        </Link>
      </div>
      <ul className={styles.catalogGrid}>
        <li className={styles.catalogTile}>
          <Link href={routes.constructor} className={`${styles.tileLink} ${styles.createTile}`}>
            <Image src="/storefront/catalog-plus.svg" alt="" width={45} height={41} />
            <span>Создать вещь</span>
          </Link>
        </li>
        {catalog.map((product) => (
          <li className={styles.catalogTile} key={product.slug}>
            <Link href={routes.product(product.slug)} className={styles.tileLink} data-product={product.slug}>
              <div className={styles.tileArt}>
                <Image
                  src={product.image}
                  alt=""
                  fill
                  sizes="(max-width: 640px) 50vw, (max-width: 1184px) 33vw, 395px"
                />
              </div>
              <span className={styles.tileCaption}>
                <span className={styles.tileName}>{product.name}</span>
                <span className={styles.tilePrice}>{formatMoney(product.price)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
