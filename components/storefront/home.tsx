import { CatalogGrid } from "./catalog-grid";
import { StorefrontHero } from "./hero";
import styles from "./storefront.module.css";

export function StorefrontHome() {
  return (
    <>
      <main className={`dz-shell ${styles.home}`} data-page-surface="storefront">
        <StorefrontHero />
        <CatalogGrid />
      </main>
      <div className={styles.safariBottomProbe} aria-hidden="true" />
    </>
  );
}
