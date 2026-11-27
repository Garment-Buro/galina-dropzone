import Link from "next/link";
import { routes } from "@/lib/contracts";
import styles from "./storefront.module.css";

export function StorefrontHeader({ home = false }: { home?: boolean }) {
  return (
    <header className={styles.header}>
      <nav className={`dz-shell ${styles.navigation}`} aria-label="Основная навигация">
        {home ? null : <Link href={routes.home} className={styles.wordmark}>АТЕЛЬЕ КОЛЛАБА</Link>}
        <div className={styles.navLinks}>
          <Link id={home ? "storefront-about-link" : undefined} href={routes.about} scroll={false}>О нас</Link>
          <Link href={routes.catalog}>Каталог</Link>
          <Link href={routes.partner}>Кабинет</Link>
        </div>
      </nav>
    </header>
  );
}
