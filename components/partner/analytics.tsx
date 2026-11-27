import { ArrowUpRight, ChevronRight, RefreshCw } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { demoCommissionRate, routes, type AnalyticsRow, type PartnerDashboard, type Utm } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import { PartnerHeader } from "./partner-ui";
import styles from "./partner.module.css";

export const utmFields: { key: keyof Utm; label: string; placeholder: string }[] = [
  { key: "utm_source", label: "Источник", placeholder: "telegram" },
  { key: "utm_medium", label: "Канал", placeholder: "social" },
  { key: "utm_campaign", label: "Кампания", placeholder: "first-drop" },
];

export function LinkAttribution({ utm }: { utm: Utm }) {
  const values = utmFields.filter(({ key }) => utm[key]);
  if (values.length === 0) return <strong>Без UTM</strong>;
  return (
    <dl className={styles.utmValues}>
      {values.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{utm[key]}</dd></div>)}
    </dl>
  );
}

function AnalyticsTable({ rows, singleItem }: { rows: AnalyticsRow[]; singleItem: boolean }) {
  return (
    <table className={styles.analyticsTable} aria-label={singleItem ? "Аналитика по ссылкам" : "Аналитика по вещам и ссылкам"}>
      <thead>
        <tr>
          <th scope="col">{singleItem ? "Ссылка" : "Вещь и ссылка"}</th>
          <th scope="col">Переходы</th>
          <th scope="col" aria-label="Оплаченные заказы">
            <span className={styles.fullLabel}>Оплаченные заказы</span>
            <span className={styles.shortLabel} aria-hidden>Заказы</span>
          </th>
          <th scope="col">Начислено</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={JSON.stringify([row.itemId, row.linkId, row.utm_source, row.utm_medium, row.utm_campaign])}>
            <th scope="row">
              {!singleItem && <span className={styles.rowName}>{row.itemName}</span>}
              <LinkAttribution utm={row} />
            </th>
            <td>{row.visits}</td>
            <td>{row.paidOrders}</td>
            <td>{formatMoney(row.commission)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AnalyticsSummary({ rows, paidOrders, singleItem = false, draft = false }: {
  rows: AnalyticsRow[];
  paidOrders: number;
  singleItem?: boolean;
  draft?: boolean;
}) {
  const totals = rows.reduce((total, row) => ({
    visits: total.visits + row.visits,
    commission: total.commission + row.commission,
  }), { visits: 0, commission: 0 });

  return (
    <>
      <dl className={styles.totals} aria-label="Показатели аналитики">
        <div><dt>Переходы</dt><dd>{totals.visits}</dd></div>
        <div><dt>Оплаченные заказы</dt><dd>{paidOrders}</dd></div>
        <div><dt>Демо-начисления</dt><dd>{formatMoney(totals.commission)}</dd></div>
      </dl>
      {rows.length > 0 ? <AnalyticsTable rows={rows} singleItem={singleItem} /> : (
        <div className={styles.empty}>
          <p>{draft ? "Опубликуй вещь, чтобы получать переходы и заказы." : "Данные появятся при первом переходе или тестовой покупке."}</p>
        </div>
      )}
      <p className={styles.finePrint}>Демо-начисление составляет {demoCommissionRate * 100}% от стоимости проданных вещей партнёра.</p>
    </>
  );
}

export function PartnerItemAnalytics({ data, itemId, refreshing, loadError, onRefresh }: {
  data: PartnerDashboard;
  itemId: string;
  refreshing: boolean;
  loadError: string;
  onRefresh: () => void;
}) {
  const item = data.items.find(({ id }) => id === itemId);

  return (
    <div className={styles.dashboard}>
      <PartnerHeader backToCabinet />
      <main className={`dz-page ${styles.dashboardMain}`}>
        <h1 className={`${styles.title} ${styles.workspaceTitle}`}>Аналитика вещей</h1>
        <div className={styles.workspaceLayout}>
          <nav className={styles.workspaceNav} aria-label="Список вещей">
            <div className={styles.workspaceNavGroup}>
              <h2>Мои вещи</h2>
              {data.items.length > 0 ? (
                <ul>
                  {data.items.map((entry) => (
                    <li key={entry.id}>
                      <Link
                        href={routes.partnerItemAnalytics(entry.id)}
                        aria-current={entry.id === itemId ? "page" : undefined}
                        scroll={false}
                      >
                        <span>{entry.name}{entry.status === "draft" && <small className={styles.navStatus}>Черновик</small>}</span>
                        <ChevronRight size={15} aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : <p className={styles.navEmpty}>Вещей пока нет.</p>}
            </div>
          </nav>
          <section className={styles.analyticsReport} aria-labelledby="item-report-title">
            {item ? (
              <>
                <div className={`${styles.dashboardIntro} ${styles.reportIntro}`}>
                  <h2 className={styles.title} id="item-report-title" aria-live="polite">{item.name}</h2>
                  <div className={styles.reportActions}>
                    {item.status === "published" && (
                      <Button variant="outline" render={<Link href={routes.product(item.slug)} />}>
                        Открыть вещь <ArrowUpRight aria-hidden />
                      </Button>
                    )}
                    <Button variant="outline" disabled={refreshing} onClick={onRefresh}>
                      <RefreshCw aria-hidden /> Обновить
                    </Button>
                  </div>
                </div>
                {loadError && <p className={styles.error} role="alert">{loadError}</p>}
                <AnalyticsSummary
                  rows={data.analytics.filter((row) => row.itemId === item.id)}
                  paidOrders={data.paidOrderCounts.byItem[item.id] ?? 0}
                  singleItem
                  draft={item.status === "draft"}
                />
              </>
            ) : (
              <div className={styles.empty}>
                <h2 className={styles.sectionTitle} id="item-report-title">Вещь не найдена</h2>
                {data.items.length > 0 ? <p>Выбери вещь из списка.</p>
                  : <Link className={styles.textLink} href={routes.partner}>Вернуться в кабинет</Link>}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
