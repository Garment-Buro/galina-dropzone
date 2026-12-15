import { Suspense } from "react";
import { ModelPicker } from "@/components/gb-constructor/ModelPicker";
import { CatalogGrid } from "./catalog-grid";
import { StorefrontHero } from "./hero";
import styles from "./storefront.module.css";

export function StorefrontHome() {
  return (
    <>
      <main className={`dz-shell ${styles.home}`} data-page-surface="storefront">
        <StorefrontHero />
        <CatalogGrid />
        <div className={styles.catalogTopSurface} aria-hidden="true" />
      </main>
      <Suspense fallback={null}><ModelPicker /></Suspense>
      <div className={styles.safariBottomProbe} aria-hidden="true" />
    </>
  );
}
