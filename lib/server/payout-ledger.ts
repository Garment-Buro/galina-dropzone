import type { PartnerDashboard } from "@/lib/contracts";
import { checkoutMode, checkoutStore } from "./checkout-store";

export function payoutsEnabled() {
  return process.env.NODE_ENV === "production" && process.env.DROPZONE_PAYOUTS_ENABLED === "1" && checkoutMode() === "live";
}

const week = 7 * 86400000;
const mondayNoonMoscow = Date.UTC(1970, 0, 5, 9);
export function payoutWindow(now: number) {
  const cutoff = mondayNoonMoscow + Math.floor((now - mondayNoonMoscow) / week) * week;
  return { cutoff, cycle: new Date(cutoff).toISOString().slice(0, 10), next: new Date(cutoff + week).toISOString() };
}

// The checkout provider records refunds against whole orders. Hold all their
// allocations until the affected lines can be determined by reconciliation.
const eligible = `
  FROM commissions c JOIN orders o ON o.id=c.order_id
  JOIN checkout_payments cp ON cp.order_id=o.id AND cp.status='paid' AND cp.provider_id IS NOT NULL
  JOIN order_fulfillment f ON f.order_id=o.id AND f.stage='delivered'
  WHERE o.status='paid' AND json_extract(o.checkout,'$.mode')='live'
    AND unixepoch(f.delivered_at)*1000<=? AND unixepoch(o.paid_at)*1000<=?
    AND NOT EXISTS (SELECT 1 FROM checkout_refunds WHERE order_id=o.id AND status!='canceled')
    AND NOT EXISTS (SELECT 1 FROM checkout_cancellations WHERE order_id=o.id)
    AND NOT EXISTS (SELECT 1 FROM payout_allocations WHERE order_id=o.id AND partner_id=c.partner_id)
    AND c.amount=(SELECT SUM((i.price-i.unit_cost)*i.quantity) FROM order_items i
      WHERE i.order_id=o.id AND i.partner_id=c.partner_id)
    AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id=o.id AND i.partner_id=c.partner_id
      AND (i.sample!=0 OR i.unit_cost IS NULL OR i.commission!=(i.price-i.unit_cost)*i.quantity))
`;

export function duePartners(now: number) {
  const { cycle, cutoff } = payoutWindow(now);
  return checkoutStore().prepare(`SELECT DISTINCT c.partner_id AS id ${eligible}
    AND NOT EXISTS (SELECT 1 FROM payout_transfers t WHERE t.partner_id=c.partner_id AND t.cycle=?)
    AND NOT EXISTS (SELECT 1 FROM payout_checks h WHERE h.partner_id=c.partner_id AND h.cycle=? AND h.retry_at>?)
    ORDER BY c.partner_id LIMIT 50`).all(cutoff, cutoff, cycle, cycle, now) as { id: string }[];
}

export function dueOrders(id: string, cutoff: number) {
  return checkoutStore().prepare(`SELECT c.order_id AS id,c.amount ${eligible} AND c.partner_id=? ORDER BY c.order_id`)
    .all(cutoff, cutoff, id) as { id: string; amount: number }[];
}

export function payoutSummary(partnerId: string, now = Date.now()): PartnerDashboard["payouts"] {
  const db = checkoutStore();
  const totals = db.prepare(`SELECT status,SUM(amount) AS total FROM payout_overview WHERE partner_id=? GROUP BY status`).all(partnerId);
  const recent = db.prepare(`SELECT cycle AS date,amount,last4,status FROM payout_overview
    WHERE partner_id=? ORDER BY id DESC LIMIT 10`).all(partnerId) as NonNullable<PartnerDashboard["payouts"]>["history"];
  const amount = (status: string) => Number(totals.find(item => item.status === status)?.total ?? 0);
  const ready = dueOrders(partnerId, now).reduce((sum, item) => sum + item.amount, 0);
  return {
    enabled: payoutsEnabled(),
    next: payoutWindow(now).next, paid: amount("paid"), awaitingSignature: amount("awaiting_signature"), processing: amount("processing"), review: amount("review"),
    ready, history: recent,
  };
}
