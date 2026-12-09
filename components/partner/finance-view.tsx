"use client";

import { ArrowDownToLine, ArrowRight, FileText } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { routes, type PartnerDashboard, type PartnerDayMetrics, type PartnerProfile } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import { CabinetIcon, CabinetPanel, CabinetSectionHeading, CabinetStat } from "./cabinet-shell";
import { count, formatCabinetDate, insidePeriod, percent, summarizeDays, trendBuckets } from "./cabinet-metrics";
import { PayoutAction } from "./payout-account";
import { CabinetLink } from "./cabinet-link";
import styles from "./cabinet.module.css";
import partnerStyles from "./partner.module.css";

function IncomeTrend({ days, asOf }: { days: PartnerDayMetrics[]; asOf: string }) {
  const titleId = useId();
  const buckets = trendBuckets(days, asOf, "month");
  const peak = Math.max(1, ...buckets.map(({ commission }) => commission));
  const points = buckets.map(({ commission }, index) => [index * 60, 56 - (commission / peak) * 46]);
  const latestIndex = buckets.findLastIndex(({ commission }) => commission > 0);
  const latest = latestIndex < 0 ? null : points[latestIndex];
  const [first, ...rest] = points;
  const path = rest.reduce((value, [x, y], index) => {
    const [previousX, previousY] = points[index];
    const midX = (previousX + x) / 2;
    return value + " C " + midX + " " + previousY + ", " + midX + " " + y + ", " + x + " " + y;
  }, "M " + first.join(" "));

  return (
    <svg className={styles.incomeTrend} viewBox="0 0 360 64" preserveAspectRatio="none" role="img" aria-labelledby={titleId}>
      <title id={titleId}>{buckets.map(({ title, commission }) => title + ": " + formatMoney(commission)).join(". ")}</title>
      <path d={path + " L 360 64 L 0 64 Z"} fill="currentColor" opacity=".14" />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      {latest && <circle cx={latest[0]} cy={latest[1]} r="3" fill="#fbfbfb" stroke="currentColor" strokeWidth="2" />}
    </svg>
  );
}

function exportAccruals(days: PartnerDayMetrics[]) {
  const csv = ["Дата;Оплаченные заказы;Демо-начислено, ₽", ...days.map(({ date, paidOrders, commission }) => [date, paidOrders, commission].join(";"))];
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "galina-dropzone-accruals.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PartnerFinance({ data, loadError, onUpdate }: {
  data: PartnerDashboard;
  loadError: string;
  onUpdate: (profile: PartnerProfile) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { partner, activity } = data;
  const accrued = summarizeDays(activity.days.all);
  const monthlyDays = insidePeriod(activity.days.all, activity.asOf, "month");
  const month = summarizeDays(monthlyDays);
  const previousMonth = summarizeDays(insidePeriod(activity.days.all, activity.asOf, "month", true));
  const growth = previousMonth.commission > 0 ? (month.commission - previousMonth.commission) / previousMonth.commission : null;
  const history = activity.days.all.filter(({ commission }) => commission > 0).slice().reverse();
  const shown = expanded ? history : history.slice(0, 3);

  return (
    <div className={styles.financePage}>
      {loadError && <p className={partnerStyles.error} role="alert">{loadError}</p>}
      <div className={styles.financeLayout}>
        <section className={styles.financeTotals} aria-label="Начисления и счёт">
          <CabinetPanel tone="dark" className={styles.financeBalance}>
            <div className={styles.balanceSummary}>
              <div>
                <p>Начислено в пилоте</p>
                <strong>{formatMoney(accrued.commission)}</strong>
                <p>{partner.payoutLast4 ? "Тестовый счёт •• " + partner.payoutLast4 : "Тестовый счёт ещё не подключён"}</p>
              </div>
              <CabinetIcon name="coins" />
            </div>
            {partner.profileComplete ? (
              <PayoutAction partner={partner} onUpdate={onUpdate} className={styles.orangeAction}>
                {partner.payoutLast4 ? "Управлять тестовым счётом" : "Подключить тестовый счёт"}
              </PayoutAction>
            ) : (
              <Button className={styles.orangeAction} render={<Link href={routes.partnerFinanceRegistration} />}>
                Заполнить данные для выплат
              </Button>
            )}
          </CabinetPanel>
          <dl className={styles.stats} aria-label="Показатели финансов">
            <CabinetStat label="Начислено" value={formatMoney(accrued.commission)} tone="dark" />
            <CabinetStat label="За 30 дней" value={formatMoney(month.commission)} />
            <CabinetStat label="Заказы" value={count.format(accrued.paidOrders)} />
          </dl>
        </section>
        <CabinetPanel tone="dark" className={styles.income}>
          <div className={styles.incomeHeader}>
            <div>
              <p>Доход</p><strong>{formatMoney(month.commission)}</strong>
              {growth !== null && <span>{growth > 0 ? "↑ +" : growth < 0 ? "↓ " : ""}{percent.format(growth)} к прошлому периоду</span>}
            </div>
            <CabinetLink href={routes.partnerAnalytics + "?period=month"}>За 30 дней</CabinetLink>
          </div>
          <IncomeTrend days={monthlyDays} asOf={activity.asOf} />
        </CabinetPanel>
        <section className={styles.history} aria-labelledby="finance-history-title">
          <CabinetSectionHeading
            title="Последние начисления" id="finance-history-title"
            action={history.length > 3 && (
              <button type="button" className={styles.smallLink} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? "Свернуть" : "Все начисления"} <ArrowRight aria-hidden="true" />
              </button>
            )}
          />
          <div className={styles.historyBody}>
            {shown.length > 0 ? (
              <ul className={styles.historyRows}>
                {shown.map(({ date, commission }) => <li key={date}><time dateTime={date}>{formatCabinetDate(date)}</time><strong>+ {formatMoney(commission)}</strong></li>)}
              </ul>
            ) : <p className={styles.emptyCopy}>Начисления появятся после первой тестовой покупки.</p>}
          </div>
          <div className={styles.financeActions}>
            <Button variant="outline" render={<CabinetLink href={routes.partnerAnalytics + "?period=month"} />}><FileText aria-hidden="true" /> Отчёт</Button>
            <Button variant="outline" disabled={history.length === 0} onClick={() => exportAccruals(history)}><ArrowDownToLine aria-hidden="true" /> CSV</Button>
          </div>
          <p className={styles.emptyCopy}>В пилоте начисления и счёт тестовые. Выплаты и возвраты не проводятся.</p>
        </section>
      </div>
    </div>
  );
}
