"use client";

import { ArrowDownToLine, ArrowRight, ChevronDown, FileText } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { routes, type PartnerDashboard, type PartnerDayMetrics, type PartnerProfile } from "@/lib/contracts";
import { formatMoney } from "@/lib/utils";
import { CabinetIcon, CabinetPanel, CabinetSectionHeading, CabinetStat } from "./cabinet-shell";
import { count, formatCabinetDate, insidePeriod, percent, periods, readCabinetPeriod, summarizeDays, trendBuckets, type CabinetPeriod } from "./cabinet-metrics";
import { PayoutDetailsAction } from "./payout-account";
import { CabinetLink } from "./cabinet-link";
import styles from "./cabinet.module.css";
import partnerStyles from "./partner.module.css";

function IncomeTrend({ days, asOf, period }: { days: PartnerDayMetrics[]; asOf: string; period: CabinetPeriod }) {
  const titleId = useId();
  const buckets = trendBuckets(days, asOf, period);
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
  const csv = ["Дата;Оплаченные заказы;Начислено, ₽", ...days.map(({ date, paidOrders, commission }) => [date, paidOrders, commission].join(";"))];
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "galina-dropzone-accruals.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PartnerFinance({ data, loadError, onProfileSaved }: {
  data: PartnerDashboard;
  loadError: string;
  onProfileSaved: (partner: PartnerProfile) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [incomePeriod, setIncomePeriod] = useState<CabinetPeriod>("month");
  const { partner, activity, payouts } = data;
  const { all: days } = activity.days;
  const { asOf } = activity;
  const accrued = summarizeDays(days);
  const month = summarizeDays(insidePeriod(days, asOf, "month"));
  const incomeDays = insidePeriod(days, asOf, incomePeriod);
  const income = summarizeDays(incomeDays).commission;
  const previousIncome = incomePeriod === "all" ? 0 : summarizeDays(insidePeriod(days, asOf, incomePeriod, true)).commission;
  const growth = previousIncome > 0 ? (income - previousIncome) / previousIncome : null;
  const history = days.filter(({ commission }) => commission > 0).slice().reverse();
  const shown = expanded ? history : history.slice(0, 3);

  return (
    <div className={styles.financePage}>
      {loadError && <p className={partnerStyles.error} role="alert">{loadError}</p>}
      <div className={styles.financeLayout}>
        <section className={styles.financeTotals} aria-label="Начисления и счёт">
          <CabinetPanel tone="dark" className={styles.financeBalance}>
            <div className={styles.balanceSummary}>
              <div>
                <p>Начислено</p>
                <strong>{formatMoney(accrued.commission)}</strong>
                <p>{partner.payoutLast4 && (partner.payoutReady === false || partner.payoutAgreement === false) ? "Обнови реквизиты для выплат" : partner.payoutLast4 ? "Счёт •• " + partner.payoutLast4 : "Реквизиты не добавлены"}</p>
              </div>
              <CabinetIcon name="coins" />
            </div>
            <PayoutDetailsAction key={partner.identityId} partner={partner} from="finance"
              onSaved={onProfileSaved} className={styles.orangeAction}>
              Реквизиты для выплат
            </PayoutDetailsAction>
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
              <p>Доход</p><strong>{formatMoney(income)}</strong>
              {growth !== null && <span>{growth > 0 ? "↑ +" : growth < 0 ? "↓ " : ""}{percent.format(growth)} к прошлому периоду</span>}
            </div>
            <label className={styles.incomePeriod}>
              <select aria-label="Период дохода" value={incomePeriod}
                onChange={(event) => setIncomePeriod(readCabinetPeriod(event.currentTarget.value) ?? "month")}
              >
                {periods.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
              <ChevronDown aria-hidden="true" />
            </label>
          </div>
          <IncomeTrend days={incomeDays} asOf={asOf} period={incomePeriod} />
        </CabinetPanel>
        {payouts && <section className={styles.history} aria-labelledby="finance-payout-title">
          <CabinetSectionHeading title="Выплаты" id="finance-payout-title" />
          <p className={styles.emptyCopy}>{payouts.enabled
            ? "Ближайший расчёт · " + formatCabinetDate(payouts.next.slice(0, 10)) + ", 12:00 МСК"
            : "Расчёт раз в 7 дней. Подготовка платёжек пока отключена."}</p>
          <ul className={styles.historyRows}>
            <li>За доставленные заказы<strong>{formatMoney(payouts.ready)}</strong></li>
            <li>На подписи у ателье<strong>{formatMoney(payouts.awaitingSignature)}</strong></li>
            <li>В обработке<strong>{formatMoney(payouts.processing)}</strong></li>
            {payouts.review > 0 && <li>На сверке<strong>{formatMoney(payouts.review)}</strong></li>}
            <li>Выплачено<strong>{formatMoney(payouts.paid)}</strong></li>
          </ul>
          {!!payouts.history.length && <ul className={styles.historyRows} aria-label="Последние выплаты">
            {payouts.history.map(row => <li key={row.date}>
              <span>{formatCabinetDate(row.date)} · •• {row.last4}</span>
              <span>{{ paid: "Выплачено", review: "На сверке", processing: "В обработке", awaiting_signature: "На подписи" }[row.status]}</span>
              <strong>{formatMoney(row.amount)}</strong>
            </li>)}
          </ul>}
        </section>}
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
            ) : <p className={styles.emptyCopy}>Начисления появятся после первого оплаченного заказа.</p>}
          </div>
          <div className={styles.financeActions}>
            <Button variant="outline" render={<CabinetLink href={routes.partnerAnalytics + "?period=month"} />}><FileText aria-hidden="true" /> Отчёт</Button>
            <Button variant="outline" disabled={history.length === 0} onClick={() => exportAccruals(history)}><ArrowDownToLine aria-hidden="true" /> CSV</Button>
          </div>
        </section>
      </div>
    </div>
  );
}
