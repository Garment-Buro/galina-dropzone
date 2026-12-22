"use client";

import { ArrowRight, ArrowUpRight, ChartNoAxesColumnIncreasing, Ellipsis, PenLine, Plus } from "lucide-react";
import { ProductLink } from "@/components/storefront/product-link";
import Link from "next/link";
import type { ReactNode } from "react";
import { ModelPicker, ModelPickerLink } from "@/components/gb-constructor/ModelPicker";
import { Button } from "@/components/ui/button";
import { garmentColors, routes, type PartnerDashboard, type PartnerItem, type PartnerLink } from "@/lib/contracts";
import { partnerEmailHref } from "@/lib/partner-email-route";
import { formatMoney } from "@/lib/utils";
import { LinkAttribution } from "./analytics";
import { CabinetIcon, CabinetPanel } from "./cabinet-shell";
import { CabinetLink } from "./cabinet-link";
import { count } from "./cabinet-metrics";
import { CabinetProductImage } from "./product-image";
import styles from "./cabinet.module.css";
import partnerStyles from "./partner.module.css";

type ProductActionsProps = {
  item: PartnerItem;
  onCreateLink: (item: PartnerItem) => void;
  copyButton: (link: PartnerLink) => ReactNode;
  copyFallbackField: (link: PartnerLink) => ReactNode;
};

function ProductTile({ item, visits, orders, onManage }: {
  item: PartnerItem;
  visits: number;
  orders: number;
  onManage: (item: PartnerItem) => void;
}) {
  const published = item.status === "published";
  const itemName = item.name;
  return (
    <article className={styles.productTile}>
      <Link href={routes.partnerItem(item.id)} className={styles.tileLink}>
        <CabinetProductImage item={item} />
        <div className={styles.tileProductLine}><h2>{itemName}{!published && <small className="block text-xs font-medium text-muted-foreground">Черновик</small>}</h2><strong>{formatMoney(item.price)}</strong></div>
      </Link>
      <dl className={styles.tileMetrics}>
        <div><dt>Просмотры</dt><dd>{count.format(visits)}</dd></div>
        <div><dt>Продажи</dt><dd>{count.format(orders)}</dd></div>
      </dl>
      <Button
        variant="secondary" size="icon" className={styles.tileMenu}
        aria-label={"Управление товаром " + itemName} aria-haspopup="dialog" onClick={() => onManage(item)}
      ><Ellipsis aria-hidden="true" /></Button>
    </article>
  );
}

export function ProductActions({ item, onCreateLink, copyButton, copyFallbackField }: ProductActionsProps) {
  const published = item.status === "published";
  return (
      <>
        <p>{published ? "Опубликован" : "Черновик"} · {garmentColors.find((color) => color.id === item.color)?.name} · {item.size}</p>
        <div className={styles.tileActions}>
          <Button variant="outline" render={<Link href={routes.partnerItem(item.id)} />}><PenLine aria-hidden="true" /> {published ? "Ссылки и статистика" : "Карточка и образец"}</Button>
          <Button variant="outline" render={<CabinetLink href={routes.partnerItemAnalytics(item.id)} />}><ChartNoAxesColumnIncreasing aria-hidden="true" /> Аналитика</Button>
          {published && <Button variant="outline" render={<ProductLink href={routes.product(item.slug)} />}>Открыть вещь <ArrowUpRight aria-hidden="true" /></Button>}
          {published && <Button onClick={() => onCreateLink(item)}>Создать UTM-ссылку</Button>}
        </div>
        {item.links.length > 0 && (
          <ul className={partnerStyles.savedLinks} aria-label={"Ссылки для вещи " + item.name}>
            {item.links.map((link) => (
              <li key={link.id}>
                <div className={partnerStyles.savedLinkRow}><LinkAttribution utm={link} />{copyButton(link)}</div>
                {copyFallbackField(link)}
              </li>
            ))}
          </ul>
        )}
      </>
  );
}

export function PartnerProducts({ data, loadError, onManage }:
  | { data: PartnerDashboard; loadError: string; onManage: (item: PartnerItem) => void }
  | { data?: undefined; loadError?: undefined; onManage?: undefined }
) {
  const viewsByItem = new Map<string, number>();
  for (const { itemId, visits } of data?.analytics ?? []) {
    viewsByItem.set(itemId, (viewsByItem.get(itemId) ?? 0) + visits);
  }
  const hasPayout = Boolean(data?.partner.payoutLast4);
  const needsProfileDetails = Boolean(data?.partner.verifiedEmail && !data.partner.profileComplete);
  return (
    <div className={styles.products}>
      <CabinetPanel tone="dark" className={styles.salesBanner}>
        <div className={styles.salesSummary}>
          <div>
            <h2>{data && !needsProfileDetails ? "Продажи открыты" : "Открой продажи"}</h2>
            <p>{needsProfileDetails ? "Сохраняй вещи в черновиках. Заполни профиль, чтобы открыть продажи."
              : data ? "Публикуй товары и получай вознаграждение за продажи." : "Зарегистрируйся, чтобы публиковать товары и получать доход."}</p>
          </div>
          <CabinetIcon name="open-sales" />
        </div>
        <Button className={styles.orangeAction} render={needsProfileDetails
          ? <Link href={routes.partnerGuestRegistration} />
          : data ? <CabinetLink href={hasPayout ? routes.partnerAnalytics : routes.partnerFinance} />
            : <Link href={partnerEmailHref()} />}>
          {needsProfileDetails ? "Заполнить данные партнёра"
            : data ? (hasPayout ? "К аналитике" : "Настроить выплаты") : "Зарегистрироваться"} <ArrowRight aria-hidden="true" />
        </Button>
      </CabinetPanel>
      {loadError && <p className={partnerStyles.error} role="alert">{loadError}</p>}
      <div className={styles.productGrid}>
        <ModelPickerLink partner id="partner-create-item" className={styles.createTile}>
          <Plus aria-hidden="true" />
          <span>Создать вещь</span>
        </ModelPickerLink>
        <ModelPicker partner />
        {data && onManage && data.items.map((item) => (
          <ProductTile
            key={item.id} item={item}
            visits={viewsByItem.get(item.id) ?? 0} orders={data.paidOrderCounts.byItem[item.id] ?? 0}
            onManage={onManage}
          />
        ))}
      </div>
      {!data?.items.length && <p className={styles.emptyCopy}>Здесь появятся твои черновики и опубликованные товары.</p>}
    </div>
  );
}
