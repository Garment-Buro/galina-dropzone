import type { DatabaseSync } from "node:sqlite";
import type { AnalyticsRow, PartnerDashboard, PartnerDayMetrics } from "@/lib/contracts";
import { partnerToday } from "@/lib/partner-account";

type WindowRow = AnalyticsRow & { period: "all" | "week" | "month" };
type ItemDayRow = PartnerDayMetrics & { itemId: string | null };
const dayMs = 86_400_000;

function windowStart(asOf: string, days: number) {
  // The registration and cabinet use the Minsk calendar. SQLite timestamps are stored in UTC.
  const midnight = new Date(asOf + "T00:00:00+03:00").getTime();
  return new Date(midnight - (days - 1) * dayMs).toISOString().slice(0, 19).replace("T", " ");
}

export function getPartnerMetrics(db: DatabaseSync, partnerId: string): Pick<PartnerDashboard, "analytics" | "activity"> {
  const asOf = partnerToday();
  const rows = db.prepare(`
    WITH periods(period, starts_at) AS (
      VALUES ('all', NULL), ('week', ?), ('month', ?)
    ), owned AS (
      SELECT id, name FROM partner_items WHERE partner_id = ? AND status = 'published'
    ), traffic AS (
      SELECT p.period, v.item_id, v.link_id, v.utm_source, v.utm_medium, v.utm_campaign, COUNT(*) AS visits
      FROM visits v JOIN owned ON owned.id = v.item_id CROSS JOIN periods p
      WHERE p.starts_at IS NULL OR v.visited_at >= p.starts_at
      GROUP BY p.period, v.item_id, v.link_id, v.utm_source, v.utm_medium, v.utm_campaign
    ), sales AS (
      SELECT p.period, oi.partner_item_id AS item_id, oi.link_id, oi.utm_source, oi.utm_medium, oi.utm_campaign,
        COUNT(DISTINCT oi.order_id) AS paid_orders, SUM(oi.commission) AS commission
      FROM order_items oi
      JOIN owned ON owned.id = oi.partner_item_id
      JOIN orders o ON o.id = oi.order_id AND o.status = 'paid' AND NOT EXISTS (SELECT 1 FROM order_fulfillment f WHERE f.order_id=o.id AND f.stage='cancelled')
      JOIN commissions c ON c.order_id = o.id AND c.partner_id = oi.partner_id
      CROSS JOIN periods p
      WHERE p.starts_at IS NULL OR COALESCE(o.paid_at, c.created_at) >= p.starts_at
      GROUP BY p.period, oi.partner_item_id, oi.link_id, oi.utm_source, oi.utm_medium, oi.utm_campaign
    ), groups AS (
      SELECT p.period, l.item_id, l.id AS link_id, l.utm_source, l.utm_medium, l.utm_campaign
        FROM partner_links l JOIN owned ON owned.id = l.item_id CROSS JOIN periods p
      UNION
      SELECT period, item_id, link_id, utm_source, utm_medium, utm_campaign FROM traffic
      UNION
      SELECT period, item_id, link_id, utm_source, utm_medium, utm_campaign FROM sales
    )
    SELECT g.period, g.item_id AS itemId, owned.name AS itemName, g.link_id AS linkId,
      g.utm_source, g.utm_medium, g.utm_campaign,
      COALESCE(t.visits, 0) AS visits, COALESCE(s.paid_orders, 0) AS paidOrders, COALESCE(s.commission, 0) AS commission
    FROM groups g JOIN owned ON owned.id = g.item_id
    LEFT JOIN traffic t ON t.period = g.period AND t.item_id = g.item_id AND t.link_id IS g.link_id
      AND t.utm_source = g.utm_source AND t.utm_medium = g.utm_medium AND t.utm_campaign = g.utm_campaign
    LEFT JOIN sales s ON s.period = g.period AND s.item_id = g.item_id AND s.link_id IS g.link_id
      AND s.utm_source = g.utm_source AND s.utm_medium = g.utm_medium AND s.utm_campaign = g.utm_campaign
    ORDER BY owned.name, g.link_id IS NULL, g.utm_source, g.utm_medium, g.utm_campaign
  `).all(windowStart(asOf, 7), windowStart(asOf, 30), partnerId) as unknown as WindowRow[];
  const grouped: Record<WindowRow["period"], AnalyticsRow[]> = { all: [], week: [], month: [] };
  for (const { period, ...row } of rows) grouped[period].push(row);

  const dailyRows = db.prepare(`
    WITH owned AS (
      SELECT id, partner_id FROM partner_items WHERE partner_id = ? AND status = 'published'
    ), converted AS (
      SELECT DISTINCT oi.visit_id, oi.partner_item_id AS item_id
      FROM order_items oi
      JOIN owned ON owned.id = oi.partner_item_id AND owned.partner_id = oi.partner_id
      JOIN orders o ON o.id = oi.order_id AND o.status = 'paid' AND NOT EXISTS (SELECT 1 FROM order_fulfillment f WHERE f.order_id=o.id AND f.stage='cancelled')
      JOIN commissions c ON c.order_id = o.id AND c.partner_id = oi.partner_id
      WHERE oi.visit_id IS NOT NULL
    ), counts AS (
      SELECT DATE(v.visited_at, '+3 hours') AS date, v.item_id AS item_id,
        COUNT(*) AS visits, COUNT(converted.visit_id) AS converted_visits, 0 AS paid_orders, 0 AS commission
      FROM visits v JOIN owned ON owned.id = v.item_id
      LEFT JOIN converted ON converted.visit_id = v.id AND converted.item_id = v.item_id
      GROUP BY date, v.item_id
    ), partner_sales AS (
      SELECT c.order_id, DATE(COALESCE(o.paid_at, c.created_at), '+3 hours') AS date, c.amount
      FROM commissions c JOIN orders o ON o.id = c.order_id AND o.status = 'paid' AND NOT EXISTS (SELECT 1 FROM order_fulfillment f WHERE f.order_id=o.id AND f.stage='cancelled')
      WHERE c.partner_id = ?
    ), metrics AS (
      SELECT * FROM counts
      UNION ALL
      SELECT date, NULL, SUM(visits), SUM(converted_visits), 0, 0 FROM counts GROUP BY date
      UNION ALL
      SELECT p.date, NULL, 0, 0, COUNT(*), SUM(p.amount) FROM partner_sales p GROUP BY p.date
      UNION ALL
      SELECT p.date, oi.partner_item_id, 0, 0, COUNT(DISTINCT p.order_id), SUM(oi.commission)
      FROM partner_sales p
      JOIN order_items oi ON oi.order_id = p.order_id AND oi.partner_id = ?
      JOIN owned ON owned.id = oi.partner_item_id
      GROUP BY p.date, oi.partner_item_id
    )
    SELECT date, item_id AS itemId, SUM(visits) AS visits, SUM(converted_visits) AS convertedVisits,
      SUM(paid_orders) AS paidOrders, SUM(commission) AS commission
    FROM metrics GROUP BY date, item_id ORDER BY date
  `).all(partnerId, partnerId, partnerId) as unknown as ItemDayRow[];
  const days: PartnerDashboard["activity"]["days"] = { all: [], byItem: {} };
  for (const { itemId, ...day } of dailyRows) {
    const series = itemId === null ? days.all : (days.byItem[itemId] ??= []);
    series.push(day);
  }
  return { analytics: grouped.all, activity: { asOf, recent: { week: grouped.week, month: grouped.month }, days } };
}
