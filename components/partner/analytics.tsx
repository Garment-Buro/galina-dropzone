"use client";

import { ArrowRight, ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react";
import { ProductLink } from "@/components/storefront/product-link";
import { useId, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { routes, type AnalyticsRow, type PartnerDashboard, type PartnerItem, type Utm } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import { CabinetIcon, CabinetPanel, CabinetSectionHeading, CabinetStat, type CabinetAsset } from "./cabinet-shell";
import { count, insidePeriod, periods, percent, summarizeDays, trendBuckets, type CabinetPeriod } from "./cabinet-metrics";
import { CabinetProductImage } from "./product-image";
import { CabinetLink, navigateCabinet } from "./cabinet-link";
import { readCabinetView } from "./cabinet-routing";
import styles from "./cabinet.module.css";
import partnerStyles from "./partner.module.css";

export const utmFields: { key: keyof Utm; label: string; placeholder: string }[] = [
  { key: "utm_source", label: "Источник", placeholder: "telegram" },
  { key: "utm_medium", label: "Канал", placeholder: "social" },
  { key: "utm_campaign", label: "Кампания", placeholder: "first-drop" },
];

export function LinkAttribution({ utm }: { utm: Utm }) {
  const values = utmFields.filter(({ key }) => utm[key]);
  if (values.length === 0) return <strong>Без UTM</strong>;
  return (
    <dl className={partnerStyles.utmValues}>
      {values.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{utm[key]}</dd></div>)}
    </dl>
  );
}

function AnalyticsTable({ rows, singleItem }: { rows: AnalyticsRow[]; singleItem: boolean }) {
  return (
    <table className={partnerStyles.analyticsTable} aria-label={singleItem ? "Аналитика по ссылкам" : "Аналитика по изделиям и ссылкам"}>
      <thead>
        <tr><th scope="col">{singleItem ? "Ссылка" : "Изделие и ссылка"}</th><th scope="col">Переходы</th><th scope="col">Заказы</th><th scope="col">Начислено</th></tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={JSON.stringify([row.itemId, row.linkId, row.utm_source, row.utm_medium, row.utm_campaign])}>
            <th scope="row">
              {!singleItem && <span className={partnerStyles.rowName}>{row.itemName}</span>}
              <LinkAttribution utm={row} />
            </th>
            <td>{count.format(row.visits)}</td>
            <td>{count.format(row.paidOrders)}</td>
            <td>{formatMoney(row.commission)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const chartOptions = [
  { value: "paidOrders", label: "Заказы" },
  { value: "visits", label: "Переходы" },
] as const;
type ChartMetric = (typeof chartOptions)[number]["value"];

function SalesChart({ points, period }: { period: CabinetPeriod; points: ReturnType<typeof trendBuckets> }) {
  const name = useId();
  const [metric, setMetric] = useState<ChartMetric>("paidOrders");
  const peak = Math.max(1, ...points.map((point) => point[metric]));
  const latest = points.findLastIndex((point) => point[metric] > 0);
  const title = metric === "paidOrders" ? "Динамика оплаченных заказов" : "Динамика переходов";
  return (
    <CabinetPanel className={styles.chartPanel}>
      <CabinetSectionHeading
        title={title} id="cabinet-chart-title"
        action={
          <fieldset className={styles.chartMode}>
            <legend className="sr-only">Показатель графика</legend>
            {chartOptions.map(({ value, label }) => (
              <label key={value}>
                <input type="radio" name={name} checked={value === metric} onChange={() => setMetric(value)} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        }
      />
      <ol key={metric + period} className={styles.bars} aria-labelledby="cabinet-chart-title">
        {points.map((point, index) => {
          const value = point[metric];
          return (
            <li key={point.date} data-latest={index === latest || undefined} aria-label={point.title + " · " + count.format(value)}>
              <div className={styles.barTrack} style={{ "--bar-delay": index * 24 + "ms" } as CSSProperties}>
                <span className={styles.barValue} aria-hidden="true">
                  {index === latest && count.format(value) + (metric === "paidOrders" ? " шт." : "")}
                </span>
                <span className={styles.bar} style={{ "--bar-fraction": value / peak } as CSSProperties} aria-hidden="true" />
              </div>
              <span className={styles.barLabel} aria-hidden="true">{point.label}</span>
            </li>
          );
        })}
      </ol>
    </CabinetPanel>
  );
}

const sources = [
  { label: "Telegram", icon: "telegram", aliases: ["telegram", "tg", "t.me", "telegram.org"] },
  { label: "Instagram", icon: "instagram", aliases: ["instagram", "ig", "inst", "instagram.com"] },
  { label: "ВКонтакте", icon: "vk", aliases: ["vk", "vkontakte", "vk.com", "вконтакте"] },
  { label: "Другие / неизвестно", icon: "source", aliases: [] },
] as const satisfies readonly { label: string; icon: CabinetAsset | "vk"; aliases: readonly string[] }[];

function TrafficSources({ rows }: { rows: AnalyticsRow[] }) {
  const counts = sources.map(() => 0);
  const allVisits = rows.reduce((total, { visits, utm_source }) => {
    const source = utm_source.toLowerCase();
    const index = sources.findIndex(({ aliases }: { aliases: readonly string[] }) => aliases.includes(source));
    counts[index >= 0 ? index : sources.length - 1] += visits;
    return total + visits;
  }, 0);
  return (
    <CabinetPanel className={styles.sourcePanel}>
      <CabinetSectionHeading title="Откуда приходят покупатели" id="cabinet-sources-title" />
      <ul className={styles.sources} aria-labelledby="cabinet-sources-title">
          {sources.map(({ label, icon }, index) => {
            const share = allVisits ? counts[index] / allVisits : 0;
            return (
              <li key={label} data-primary={index === 0 || undefined}>
                <span className={styles.sourceIcon} aria-hidden="true">{icon === "vk" ? <b>VK</b> : <CabinetIcon name={icon} />}</span>
                <span className={styles.sourceName} title={icon === "source" ? "Включая переходы без UTM" : undefined}>{label}</span>
                <span className={styles.sourceTrack} aria-hidden="true"><span style={{ width: share * 100 + "%" }} /></span>
                <b>{percent.format(share)}</b>
              </li>
            );
          })}
      </ul>
    </CabinetPanel>
  );
}

function ReportProduct({ item }: { item: PartnerItem }) {
  const published = item.status === "published";
  return (
    <ProductLink className={styles.reportProduct} href={published ? routes.product(item.slug) : routes.partnerItem(item.id)}>
      <CabinetProductImage item={item} />
      <div>
        <h2 title={item.name}>{item.name}</h2>
        <p>{published ? "Приём заказов открыт" : "Черновик"} · {formatMoney(item.price)}</p>
      </div>
      <span className={styles.reportLink}>
        {published ? <>Открыть вещь <ArrowUpRight aria-hidden="true" /></> : <>К черновику <ArrowRight aria-hidden="true" /></>}
      </span>
    </ProductLink>
  );
}

export function PartnerAnalytics({ data, itemId, period = "week", loadError, onRetry }: {
  data: PartnerDashboard;
  itemId?: string;
  period?: CabinetPeriod;
  loadError: string;
  onRetry: () => void;
}) {
  const periodName = useId();
  const { activity } = data;
  const selectedItem = itemId ? data.items.find(({ id }) => id === itemId) : undefined;
  const filtered = selectedItem !== undefined;
  const periodRows = period === "all" ? data.analytics : activity.recent[period];
  const rows = filtered ? periodRows.filter((row) => row.itemId === itemId) : periodRows;
  const series = selectedItem ? (activity.days.byItem[selectedItem.id] ?? []) : activity.days.all;
  const dayMetrics = insidePeriod(series, activity.asOf, period);
  const totals = summarizeDays(dayMetrics);
  const previous = summarizeDays(insidePeriod(series, activity.asOf, period, true));
  const growth = period === "all" || previous.commission === 0
    ? null
    : (totals.commission - previous.commission) / previous.commission;
  const conversion = totals.visits > 0 ? percent.format(totals.convertedVisits / totals.visits) : "—";
  const rankedItems = selectedItem ? [] : data.items.map((item) => ({
    item,
    totals: summarizeDays(insidePeriod(activity.days.byItem[item.id] ?? [], activity.asOf, period)),
  })).sort((left, right) =>
    right.totals.commission - left.totals.commission || right.totals.visits - left.totals.visits,
  ).slice(0, 2);

  function navigateAnalytics(change: { itemId?: string; period?: CabinetPeriod }) {
    const url = new URL(window.location.href);
    const current = readCabinetView(url.pathname, url.searchParams);
    if (current.kind !== "analytics") return;

    // History reflects the previous change even when two filters update before React next renders.
    const selectedId = change.itemId ?? current.itemId;
    const selectedPeriod = change.period ?? current.period ?? "week";
    const href = selectedId ? routes.partnerItemAnalytics(selectedId) : routes.partnerAnalytics;
    navigateCabinet(href + "?period=" + selectedPeriod, { scroll: false, replace: change.period !== undefined });
  }

  return (
    <div className={styles.analytics}>
      <div className={styles.analyticsFilters}>
        <label className={styles.select}>
          <span className="sr-only">Изделие</span>
          <select value={selectedItem?.id ?? ""} onChange={(event) => navigateAnalytics({ itemId: event.target.value })}>
            <option value="">Все изделия</option>
            {data.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
        <fieldset className={styles.periods}>
          <legend className="sr-only">Период аналитики</legend>
          {periods.map(({ value, label }) => (
            <label key={value}>
              <input type="radio" name={periodName} checked={period === value} onChange={() => navigateAnalytics({ period: value })} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      </div>
      {loadError && (
        <div className={styles.analyticsError}>
          <p className={partnerStyles.error} role="alert">{loadError}</p>
          <Button type="button" variant="outline" onClick={onRetry}>Повторить</Button>
        </div>
      )}
      {itemId && !selectedItem && <p role="status" className={styles.emptyCopy}>Этого изделия нет в кабинете. Показаны все изделия.</p>}
      {selectedItem && <ReportProduct item={selectedItem} />}
      <CabinetPanel tone="dark" className={styles.earnings}>
        <div><p>Твой заработок</p><strong>{formatMoney(totals.commission)}</strong></div>
        {growth !== null && (
          <div className={styles.comparison}>
            <strong data-growth={Math.sign(growth)}>{growth > 0 ? "+" : ""}{percent.format(growth)}</strong>
            <span>{period === "week" ? "к прошлой неделе" : "к прошлым 30 дням"}</span>
          </div>
        )}
      </CabinetPanel>
      <dl className={styles.stats} aria-label="Показатели аналитики">
        <CabinetStat label="Переходы" value={count.format(totals.visits)} icon="visits" />
        <CabinetStat label="Заказы" value={count.format(totals.paidOrders) + " шт."} icon="orders" />
        <CabinetStat label="Конверсия" value={conversion} icon="conversion" />
      </dl>
      <div className={styles.analyticsPanels}>
        <SalesChart period={period} points={trendBuckets(dayMetrics, activity.asOf, period)} />
        <TrafficSources rows={rows} />
      </div>
      {!selectedItem && <CabinetPanel className={styles.analyticsProducts}>
        <CabinetSectionHeading
          title="Твои изделия"
          id="cabinet-rank-title"
          action={<CabinetLink className={styles.smallLink} href={routes.partner}>Все изделия <ArrowRight aria-hidden="true" /></CabinetLink>}
        />
        {rankedItems.length > 0 ? (
          <ul className={styles.rankedItems} aria-labelledby="cabinet-rank-title">
            {rankedItems.map(({ item, totals: metrics }) => (
              <li key={item.id}>
                <CabinetLink href={routes.partnerItemAnalytics(item.id) + "?period=" + period}>
                  <CabinetProductImage item={item} />
                  <span><b>{item.name}</b><small>{count.format(metrics.paidOrders)} оплачено · {formatMoney(metrics.commission)}</small></span>
                  <ChevronRight aria-hidden="true" />
                </CabinetLink>
              </li>
            ))}
          </ul>
        ) : <p className={styles.emptyCopy}>Добавь первое изделие, чтобы видеть его результаты.</p>}
      </CabinetPanel>}
      <details className={styles.attribution}>
        <summary>Переходы и заказы по ссылкам</summary>
        {rows.length > 0 ? <AnalyticsTable rows={rows} singleItem={filtered} /> : <p className={styles.emptyCopy}>В этом периоде пока нет данных по ссылкам.</p>}
      </details>
    </div>
  );
}
