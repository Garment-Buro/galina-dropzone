import type { PartnerDayMetrics } from "@/lib/contracts";

export type CabinetPeriod = "week" | "month" | "all";

export const periods: { value: CabinetPeriod; label: string }[] = [
  { value: "week", label: "7 дней" },
  { value: "month", label: "30 дней" },
  { value: "all", label: "Всё время" },
];

export function readCabinetPeriod(value: string | string[] | undefined): CabinetPeriod | undefined {
  return periods.find((period) => period.value === value)?.value;
}

const dayMs = 86_400_000;
const dateLabel = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("ru", { weekday: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function dayTimestamp(date: string) {
  return Date.parse(date + "T00:00:00.000Z");
}

function shiftDate(date: string, days: number) {
  return new Date(dayTimestamp(date) + days * dayMs).toISOString().slice(0, 10);
}

function periodLength(period: CabinetPeriod) {
  return period === "week" ? 7 : 30;
}

export function formatCabinetDate(date: string) {
  return longDate.format(dayTimestamp(date));
}

export function insidePeriod(days: PartnerDayMetrics[], asOf: string, period: CabinetPeriod, previous = false) {
  if (period === "all") return days;
  const length = periodLength(period);
  const end = previous ? shiftDate(asOf, -length) : asOf;
  const start = shiftDate(end, 1 - length);
  return days.filter(({ date }) => date >= start && date <= end);
}

export function summarizeDays(days: PartnerDayMetrics[]) {
  return days.reduce((total, { visits, convertedVisits, paidOrders, commission }) => ({
    visits: total.visits + visits,
    convertedVisits: total.convertedVisits + convertedVisits,
    paidOrders: total.paidOrders + paidOrders,
    commission: total.commission + commission,
  }), { visits: 0, convertedVisits: 0, paidOrders: 0, commission: 0 });
}

export function trendBuckets(days: PartnerDayMetrics[], asOf: string, period: CabinetPeriod) {
  const firstDay = days[0]?.date ?? asOf;
  const span = period === "all"
    ? Math.max(7, Math.round((dayTimestamp(asOf) - dayTimestamp(firstDay)) / dayMs) + 1)
    : periodLength(period);
  const from = shiftDate(asOf, 1 - span);

  return Array.from({ length: 7 }, (_, index) => {
    const start = shiftDate(from, Math.floor(index * span / 7));
    const end = shiftDate(from, Math.floor((index + 1) * span / 7) - 1);
    const stamp = dayTimestamp(start);
    const label = span === 7 ? weekday.format(stamp) : dateLabel.format(stamp);
    return {
      date: start,
      label,
      title: start === end ? formatCabinetDate(start) : formatCabinetDate(start) + " – " + formatCabinetDate(end),
      ...summarizeDays(days.filter(({ date }) => date >= start && date <= end)),
    };
  });
}

export const count = new Intl.NumberFormat("ru");
export const percent = new Intl.NumberFormat("ru", { style: "percent", maximumFractionDigits: 1 });
