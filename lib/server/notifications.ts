import type { AccountNotification, NotificationAudience, NotificationUpdate, OrderEvent } from "@/lib/contracts";
import { customerOrderEvent } from "@/lib/customer-orders";
import { database, transaction } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

type NotificationEventRow = OrderEvent & {
  order_id: string;
  planned: string | null;
  previous: string | null;
  tracking: string | null;
  carrier: string | null;
};

function syncCustomerNotifications(db: DatabaseSync, ownerId: string) {
  const events = db.prepare(`SELECT h.id,h.kind,h.stage,h.planned,h.previous,h.tracking,h.carrier,
      strftime('%Y-%m-%dT%H:%M:%fZ',h.created_at) AS at,o.id AS order_id
    FROM fulfillment_history h JOIN orders o ON o.id=h.order_id
    WHERE o.buyer_partner_id=?
      AND NOT EXISTS (SELECT 1 FROM customer_preferences p WHERE p.owner_id=o.buyer_partner_id AND p.order_notifications=0)
      AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.owner_id=o.buyer_partner_id
        AND n.audience='customer' AND n.source_id=CAST(h.id AS TEXT))
    ORDER BY h.id`).all(ownerId) as unknown as NotificationEventRow[];
  const insert = db.prepare(`INSERT OR IGNORE INTO notifications(id,owner_id,audience,source_id,title,detail,href,created_at)
    VALUES(?,?,'customer',?,?,?,?,?)`);
  for (const event of events) {
    const { title, detail } = customerOrderEvent({
      id: event.id, kind: event.kind, stage: event.stage, at: event.at,
      planned: event.planned ?? undefined, previous: event.previous ?? undefined,
      tracking: event.tracking ?? undefined, carrier: event.carrier ?? undefined,
    });
    insert.run(randomUUID(), ownerId, String(event.id), title, detail, "/account/orders/" + encodeURIComponent(event.order_id), event.at);
  }
}

export function addPartnerSaleNotification(db: DatabaseSync, ownerId: string, orderId: string, itemName: string) {
  db.prepare(`INSERT OR IGNORE INTO notifications(id,owner_id,audience,source_id,title,detail,href,created_at)
    VALUES(?,?,'partner',?,?,?, ?,?)`).run(randomUUID(), ownerId, orderId, "Новый заказ", itemName, "/partner/finance", new Date().toISOString());
}

function notificationRows(ownerId: string, audience: NotificationAudience, options: { limit?: number; unreadOnly?: boolean } = {}): AccountNotification[] {
  const { limit, unreadOnly = false } = options;
  const whereUnread = unreadOnly ? " AND read_at IS NULL" : "";
  const suffix = limit === undefined ? "" : " LIMIT ?";
  const params = limit === undefined ? [ownerId, audience] : [ownerId, audience, limit];
  return database().prepare(`SELECT id,title,detail,href,created_at AS createdAt,read_at AS readAt
    FROM notifications WHERE owner_id=? AND audience=? AND dismissed_at IS NULL${whereUnread} ORDER BY created_at DESC,rowid DESC${suffix}`)
    .all(...params) as unknown as AccountNotification[];
}

export function getNotifications(ownerId: string, audience: NotificationAudience, options: { limit?: number; unreadOnly?: boolean } = {}) {
  const db = database();
  if (audience === "customer") syncCustomerNotifications(db, ownerId);
  const notifications = notificationRows(ownerId, audience, options);
  const unreadCount = Number(db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE owner_id=? AND audience=? AND read_at IS NULL AND dismissed_at IS NULL")
    .get(ownerId, audience)?.count ?? 0);
  return { notifications, unreadCount };
}

export function updateNotifications(ownerId: string, audience: NotificationAudience, input: NotificationUpdate) {
  return transaction(db => {
    if (audience === "customer") syncCustomerNotifications(db, ownerId);
    if (input.readIds?.length) {
      const markRead = db.prepare(`UPDATE notifications SET read_at=CURRENT_TIMESTAMP
        WHERE owner_id=? AND audience=? AND id=? AND read_at IS NULL AND dismissed_at IS NULL`);
      for (const id of input.readIds) markRead.run(ownerId, audience, id);
    }
    if (input.markAllRead) db.prepare("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE owner_id=? AND audience=? AND read_at IS NULL AND dismissed_at IS NULL")
      .run(ownerId, audience);
    if (input.clearRead) db.prepare("UPDATE notifications SET dismissed_at=CURRENT_TIMESTAMP WHERE owner_id=? AND audience=? AND read_at IS NOT NULL AND dismissed_at IS NULL")
      .run(ownerId, audience);
    if (input.id) {
      if (input.delete) {
        const deleted = db.prepare("UPDATE notifications SET dismissed_at=CURRENT_TIMESTAMP WHERE id=? AND owner_id=? AND audience=? AND dismissed_at IS NULL")
          .run(input.id, ownerId, audience);
        if (!deleted.changes) throw new RequestError("Уведомление не найдено.", 404);
      } else {
        const result = db.prepare("UPDATE notifications SET read_at=? WHERE id=? AND owner_id=? AND audience=?")
          .run(input.read ? new Date().toISOString() : null, input.id, ownerId, audience);
        if (!result.changes) throw new RequestError("Уведомление не найдено.", 404);
      }
    }
    return getNotifications(ownerId, audience);
  });
}
