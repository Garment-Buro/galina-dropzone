"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { routes } from "@/lib/contracts";
import { StorefrontAccount } from "./storefront-account";
import styles from "./storefront.module.css";

export function CatalogHeader({ count }: { count: number }) {
  const header = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const row = header.current;
    const catalog = row?.parentElement;
    if (!row || !catalog) return;

    let frame = 0;
    const viewport = window.visualViewport;
    const measure = () => {
      frame = 0;
      const top = row.getBoundingClientRect().top;
      const stickyOffset = Number.parseFloat(getComputedStyle(row).insetBlockStart);
      setPinned(Math.abs(top - stickyOffset) <= 1 && top - catalog.getBoundingClientRect().top > 0.5);
    };

    function queueMeasure() {
      if (!frame) frame = requestAnimationFrame(measure);
    }

    measure();
    window.addEventListener("scroll", queueMeasure, { passive: true });
    window.addEventListener("resize", queueMeasure);
    viewport?.addEventListener("resize", queueMeasure);
    return () => {
      window.removeEventListener("scroll", queueMeasure);
      window.removeEventListener("resize", queueMeasure);
      viewport?.removeEventListener("resize", queueMeasure);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={header} className={styles.catalogHeader} data-pinned={pinned || undefined}>
      <h2 id="catalog-title" className={styles.catalogTitle}>
        <span className={styles.catalogLead} aria-hidden={pinned || undefined}>
          Выбери вещь и добавь свой штрих
        </span>
        <span className={styles.catalogCount} aria-hidden={!pinned || undefined}>
          Все <span>({count})</span>
        </span>
      </h2>
      <div className={styles.catalogActions}>
        <StorefrontAccount />
        <Link href={routes.cart} scroll={false} className={styles.bag} aria-label="Корзина" aria-haspopup="dialog" data-cart-entry>
          <Image src="/storefront/bag.png" alt="" width={30} height={30} />
        </Link>
      </div>
    </div>
  );
}
