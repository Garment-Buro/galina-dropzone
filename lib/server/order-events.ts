import type { DatabaseSync } from "node:sqlite";
import type { OrderEvent } from "@/lib/contracts";

export function installOrderEvents(db: DatabaseSync) {
  // Rows written by the original workshop contain just an event time and
  // stage. Backfill the kind without replaying mail for historic orders.
  const columns = db.prepare("PRAGMA table_info(fulfillment_history)").all();
  for (const [name, type] of Object.entries({
    kind: "TEXT NOT NULL DEFAULT 'stage'", planned: "TEXT", previous: "TEXT", tracking: "TEXT", carrier: "TEXT",
  })) {
    if (!columns.some(column => column.name === name)) db.exec("ALTER TABLE fulfillment_history ADD COLUMN " + name + " " + type);
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS fulfillment_history_order ON fulfillment_history(order_id,id DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS fulfillment_one_overdue ON fulfillment_history(order_id,planned) WHERE kind='overdue';
    CREATE TABLE IF NOT EXISTS fulfillment_mail (
      event_id INTEGER PRIMARY KEY REFERENCES fulfillment_history(id) ON DELETE CASCADE,
      state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','sending','retry','failed','skipped','sent')),
      attempts INTEGER NOT NULL DEFAULT 0, available_at INTEGER NOT NULL, lease TEXT, sent_at INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS fulfillment_mail_ready ON fulfillment_mail(state,available_at);
    CREATE TABLE IF NOT EXISTS checkout_reconciliation (
      id INTEGER PRIMARY KEY CHECK(id=1), lease TEXT NOT NULL, until INTEGER NOT NULL
    ) STRICT;
  `);
}

type Change = Omit<OrderEvent, "id" | "at">;
export function recordOrderEvent(db: DatabaseSync, orderId: string, event: Change, actor?: string) {
  const write = db.prepare(`INSERT INTO fulfillment_history
    (order_id,stage,actor,kind,planned,previous,tracking,carrier) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(order_id,planned) WHERE kind='overdue' DO NOTHING`)
    .run(orderId, event.stage, actor ?? null, event.kind, event.planned ?? null, event.previous ?? null,
      event.tracking ?? null, event.carrier ?? null);
  if (!write.changes) return false;
  // The event and outbox record share the caller's transaction. No message is
  // sent before a successful commit. Never move a demo recipient into live.
  if (process.env.DROPZONE_ORDER_EMAIL === "enabled" && process.env.DROPZONE_CHECKOUT_MODE === "live") {
    db.prepare(`INSERT INTO fulfillment_mail(event_id,available_at)
      SELECT ?,? FROM orders o JOIN partners p ON p.identity_id=o.buyer_partner_id
      LEFT JOIN customer_preferences c ON c.owner_id=o.buyer_partner_id
      WHERE o.id=? AND p.verified_email IS NOT NULL AND COALESCE(c.order_notifications,1)=1
        AND CASE WHEN json_valid(o.checkout) THEN json_extract(o.checkout,'$.mode') END='live'`)
      .run(write.lastInsertRowid, Date.now(), orderId);
  }
  return true;
}

type Row = Pick<OrderEvent, "stage" | "at" | "kind" | "id"> & {
  planned: string | null; previous: string | null; tracking: string | null; carrier: string | null;
};

export function publicOrderEvent(row: Row): OrderEvent {
  return {
    id: row.id, kind: row.kind, stage: row.stage, at: row.at,
    planned: row.planned ?? undefined, previous: row.previous ?? undefined,
    tracking: row.tracking ?? undefined, carrier: row.carrier ?? undefined,
  };
}

// Read the history with the same buyer scope as the order list. Internal
// actor names, staff identifiers, queue attempts and addresses stay private.
export function buyerOrderEvents(db: DatabaseSync, owner: string, id?: string) {
  const rows = db.prepare(`SELECT h.order_id,h.id,h.kind,h.stage,h.planned,h.previous,h.tracking,h.carrier,
      strftime('%Y-%m-%dT%H:%M:%fZ',h.created_at) AS at
    FROM fulfillment_history h JOIN orders o ON o.id=h.order_id
    WHERE o.buyer_partner_id=? AND (? IS NULL OR h.order_id=?) ORDER BY h.id DESC`)
    .all(owner, id ?? null, id ?? null) as unknown as (Row & { order_id: string })[];
  const result = new Map<string, OrderEvent[]>();
  for (const row of rows) {
    const events = result.get(row.order_id) ?? [];
    if (events.length < 50) events.push(publicOrderEvent(row));
    result.set(row.order_id, events);
  }
  return result;
}

export function recordOverdueOrders(db: DatabaseSync, now = Date.now()) {
  // The promised date lasts through the end of the Moscow calendar day.
  const rows = db.prepare(`SELECT f.order_id,f.stage,f.planned_ship_at FROM order_fulfillment f
    JOIN orders o ON o.id=f.order_id
    WHERE o.status='paid' AND f.stage IN ('confirmed','in_production')
      AND date(f.planned_ship_at,'+3 hours') < date(?,'unixepoch','+3 hours')
      AND NOT EXISTS(SELECT 1 FROM fulfillment_history h WHERE h.order_id=f.order_id
        AND h.kind='overdue' AND h.planned=f.planned_ship_at)
    LIMIT 100`).all(Math.floor(now / 1000));
  for (const row of rows) {
    recordOrderEvent(db, String(row.order_id), {
      kind: "overdue", stage: row.stage as OrderEvent["stage"], planned: String(row.planned_ship_at),
    }, "schedule");
  }
  return rows.length;
}

