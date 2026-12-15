import type { DatabaseSync } from "node:sqlite";
import type { FulfillmentStage } from "@/lib/contracts";
import { RequestError } from "./errors";
import { recordOrderEvent } from "./order-events";

type Stage = Exclude<FulfillmentStage, "awaiting_payment">;
const sequence: Stage[] = ["confirmed","in_production","shipped","delivered"];

// Shared by the payment transaction, workshop and carrier. A delayed tracking update must never undo a delivery.
export function updateFulfillment(db: DatabaseSync, orderId: string, stage: Stage, details: {
  trackingNumber?: string; trackingUrl?: string; plannedShipAt?: string; actor?: string; carrierStatus?: string;
} = {}) {
  const order = db.prepare(`SELECT o.status, f.stage, f.planned_ship_at, f.tracking_number,
      CASE WHEN json_valid(o.checkout) THEN json_extract(o.checkout,'$.productionDays') END AS days,
      COALESCE(o.paid_at, CURRENT_TIMESTAMP) AS paid_at
    FROM orders o LEFT JOIN order_fulfillment f ON o.id=f.order_id WHERE o.id=?`).get(orderId);
  if (!order) throw new RequestError("Заказ не найден.",404);
  if (stage !== "cancelled" && order.status !== "paid") throw new RequestError("Сначала оплатите заказ.",409);
  const old = order.stage as Stage | null;
  if (old === "cancelled" && stage !== old) throw new RequestError("Заказ отменён.",409);
  if (stage !== "cancelled" && old && sequence.indexOf(old) > sequence.indexOf(stage)) return;
  const previous = order.planned_ship_at ? String(order.planned_ship_at) : undefined;
  let planned = details.plannedShipAt ? new Date(details.plannedShipAt).toISOString() : previous;
  if (previous && planned && Date.parse(previous) === Date.parse(planned)) planned = previous;
  if (!planned && !old && stage === "confirmed" && Number.isSafeInteger(order.days) && Number(order.days)>0) {
    // Freeze the estimate displayed at checkout. An operator can then
    // reschedule it; missed dates remain detectable without manual input.
    const date = db.prepare("SELECT date(?, '+3 hours', ?) AS day").get(order.paid_at, "+" + order.days + " days");
    if (date?.day) planned = date.day + "T12:00:00.000Z";
  }
  const tracking = details.trackingNumber ?? (order.tracking_number ? String(order.tracking_number) : undefined);
  db.prepare(`INSERT INTO order_fulfillment(order_id,stage,tracking_number,tracking_url,planned_ship_at,delivered_at)
      VALUES(?,?,?,?,?,CASE WHEN ?='delivered' THEN CURRENT_TIMESTAMP END)
    ON CONFLICT(order_id) DO UPDATE SET stage=excluded.stage,
      tracking_number=COALESCE(excluded.tracking_number,tracking_number),
      tracking_url=COALESCE(excluded.tracking_url,tracking_url),
      planned_ship_at=COALESCE(excluded.planned_ship_at,planned_ship_at),
      delivered_at=COALESCE(delivered_at,excluded.delivered_at),
      updated_at=CASE WHEN stage IS excluded.stage
        AND (excluded.planned_ship_at IS NULL OR planned_ship_at IS excluded.planned_ship_at)
        AND (excluded.tracking_number IS NULL OR tracking_number IS excluded.tracking_number)
        THEN updated_at ELSE CURRENT_TIMESTAMP END`)
    .run(orderId,stage,tracking ?? null,details.trackingUrl ?? null,planned ?? null,stage);
  if (old !== stage) {
    recordOrderEvent(db, orderId, { kind: "stage", stage, tracking, planned, carrier: details.carrierStatus }, details.actor);
  }
  if (old && planned && planned !== previous) {
    const kind = previous && Date.parse(previous) < Date.parse(planned) ? "delay" : "plan";
    recordOrderEvent(db, orderId, { kind, stage, planned, previous }, details.actor);
  }
  if (old === stage && (details.carrierStatus || (tracking && order.tracking_number !== tracking))) {
    const last = db.prepare(`SELECT carrier,tracking FROM fulfillment_history
      WHERE order_id=? AND (carrier IS NOT NULL OR tracking IS NOT NULL) ORDER BY id DESC LIMIT 1`).get(orderId);
    if (last?.carrier !== (details.carrierStatus ?? null) || last?.tracking !== (tracking ?? null)) {
      recordOrderEvent(db, orderId, { kind: "carrier", stage, tracking, carrier: details.carrierStatus }, details.actor);
    }
  }
}

export function recordPacked(db: DatabaseSync, orderId: string, actor: string) {
  const row = db.prepare("SELECT stage,planned_ship_at FROM order_fulfillment WHERE order_id=?").get(orderId);
  if (!row || (row.stage !== "in_production" && row.stage !== "confirmed")) return;
  if (db.prepare("SELECT 1 FROM fulfillment_history WHERE order_id=? AND kind='packed'").get(orderId)) return;
  recordOrderEvent(db, orderId, {
    kind: "packed", stage: row.stage, planned: row.planned_ship_at ? String(row.planned_ship_at) : undefined,
  }, actor);
}
