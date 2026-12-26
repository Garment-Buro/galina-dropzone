import { randomUUID } from "node:crypto";
import { refreshPayment, refundPayment } from "./checkout-payment";
import { checkoutMode, checkoutStore } from "./checkout-store";
import { transaction } from "./db";
import { recordOverdueOrders } from "./order-events";
import { processOrderMail } from "./order-mail";
import { syncShipment } from "./shipping";

async function providers() {
  const db = checkoutStore();
  const mode = checkoutMode();
  if (mode === "demo") return { count: 0, errors: 0 };
  const filter = "JOIN orders o ON o.id=x.order_id WHERE json_extract(o.checkout,'$.mode')=?";
  const payments = db.prepare(`SELECT x.order_id FROM checkout_payments x ${filter} AND x.status IN ('pending','held','capturing','releasing')
    AND x.checked_at < ? ORDER BY x.checked_at ASC LIMIT 20`).all(mode, Date.now() - 60_000);
  const shipments = db.prepare(`SELECT x.order_id FROM checkout_shipments x ${filter}
    AND x.status IN ('registered','creating','shipped','attention') AND x.updated_at < ?
    AND NOT EXISTS(SELECT 1 FROM order_fulfillment WHERE order_id=o.id AND stage='cancelled')
    ORDER BY x.updated_at ASC LIMIT 20`).all(mode, Date.now() - 5 * 60_000);
  const refunds = db.prepare(`SELECT x.* FROM checkout_refunds x ${filter} AND x.status='pending'
    ORDER BY x.created_at ASC LIMIT 20`).all(mode);
  const work = [
    ...payments.map(row => () => refreshPayment(String(row.order_id))),
    ...shipments.map(row => () => syncShipment(String(row.order_id))),
    ...refunds.map(row => () => refundPayment(String(row.order_id), String(row.operation_id), Number(row.amount))),
  ];
  let errors = 0;
  // Bound provider concurrency and keep progress if one order requires review.
  const worker = async () => {
    for (let task = work.shift(); task; task = work.shift()) {
      try { await task(); } catch { errors++; }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return { count: payments.length + shipments.length + refunds.length, errors };
}

// The opt-in worker and the protected manual endpoint share one durable
// lease, even with multiple Node processes serving the same SQLite volume.
export async function reconcileCheckout() {
  const db = checkoutStore();
  const lease = randomUUID();
  const now = Date.now();
  const claim = db.prepare(`INSERT INTO checkout_reconciliation(id,lease,until) VALUES(1,?,?)
    ON CONFLICT(id) DO UPDATE SET lease=excluded.lease,until=excluded.until WHERE until<?`)
    .run(lease, now + 15 * 60_000, now);
  if (!claim.changes) return { count: 0, errors: 0, busy: true };
  try {
    const result = await providers();
    const overdue = transaction(connection => recordOverdueOrders(connection));
    const mail = await processOrderMail();
    return { ...result, overdue, mail, busy: false };
  } finally {
    db.prepare("DELETE FROM checkout_reconciliation WHERE lease=?").run(lease);
  }
}

export function startCheckoutWorker() {
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function check() {
    try {
      const result = await reconcileCheckout();
      if (result.errors || ("mail" in result && (result.mail.failed || result.mail.retry))) {
        console.warn("Checkout reconciliation needs attention", result);
      }
    } catch {
      console.error("Checkout reconciliation failed");
    } finally {
      if (!stopped) timer = setTimeout(check, 60_000).unref();
    }
  }
  timer = setTimeout(check, 1_000).unref();
  return () => { stopped = true; clearTimeout(timer); };
}

