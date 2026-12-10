import Link from "next/link";
import { routes } from "@/lib/contracts";
import styles from "./storefront.module.css";

export function StorefrontHeader() {
  return (
    <header className={styles.header}>
      <nav className={styles.navigation} aria-label="Основная навигация">
        <Link href={routes.home} className={styles.wordmark}>АТЕЛЬЕ КОЛЛАБА</Link>
        <div className={styles.navLinks}>
          <Link href={routes.about} scroll={false}>О нас</Link>
          <Link href={routes.catalog}>Каталог</Link>
          <Link href={routes.customer}>Кабинет</Link>
        </div>
      </nav>
    </header>
  );
}
