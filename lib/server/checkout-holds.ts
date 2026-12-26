import type { DatabaseSync } from "node:sqlite";
import { reservationMinutes } from "./batches";
import { RequestError } from "./errors";
import { prepareUnits } from "./unit-spec";

type Hold = { action: "capture" | "cancel" | null; expires_at: number; started_at: number | null };
export function getHold(db: DatabaseSync, id: string) {
  return db.prepare("SELECT * FROM checkout_holds WHERE order_id=?").get(id) as Hold | undefined;
}

// Run inside a write transaction. Commit exactly one decision before contacting
// the acquirer, even if an operator, a webhook and the worker run concurrently.
export function decideHold(db: DatabaseSync, id: string, expires: number, cancel = false) {
  const now = Date.now();
  let hold = getHold(db, id);
  if (!hold) {
    const reserved = db.prepare(`SELECT 1 FROM orders o LEFT JOIN order_fulfillment f ON o.id=f.order_id
      WHERE o.id=? AND o.status='pending' AND f.stage IS NOT 'cancelled'
      AND o.created_at > datetime('now','-${reservationMinutes} minutes')`).get(id);
    cancel ||= !reserved;
    db.prepare("INSERT INTO checkout_holds(order_id,expires_at) VALUES(?,?)").run(id, expires);
    if (!cancel && expires > now) prepareUnits(db, id);
    hold = getHold(db, id)!;
  }
  if (hold.action) {
    if (cancel && hold.action === "capture") throw new RequestError("Списание уже начато. Проверьте статус.", 409);
    return hold;
  }
  if (cancel || Math.min(expires, hold.expires_at) <= now) {
    db.prepare("UPDATE checkout_holds SET action='cancel',started_at=? WHERE order_id=?").run(now, id);
  } else {
    db.prepare(`UPDATE checkout_holds SET action='capture',started_at=? WHERE order_id=? AND EXISTS(
      SELECT 1 FROM orders o JOIN work_projects p ON p.order_id=o.id
      JOIN checkout_payments cp ON cp.order_id=o.id LEFT JOIN order_fulfillment f ON f.order_id=o.id
      WHERE o.id=checkout_holds.order_id AND o.status='pending' AND o.paid_at IS NULL AND f.stage IS NULL
      AND cp.status='held' AND p.state='inbox' AND p.tech IS NOT NULL AND p.token IS NOT NULL
      AND (SELECT SUM(quantity) FROM order_items WHERE order_id=o.id)=
          (SELECT COUNT(*) FROM order_items i JOIN production_units u ON u.line_id=i.id WHERE i.order_id=o.id)
      AND NOT EXISTS (SELECT 1 FROM order_items i LEFT JOIN production_units u ON u.line_id=i.id
        LEFT JOIN work_units w ON w.id=u.id WHERE i.order_id=o.id AND
        (w.id IS NULL OR w.confirmed<>1 OR w.issue IS NOT NULL OR w.plan IS NULL OR w.token IS NULL
        OR w.lane<>'inbox' OR (w.requires_dtf=1 AND p.dtf IS NULL)))
    )`).run(now, id);
  }
  return getHold(db, id)!;
}
