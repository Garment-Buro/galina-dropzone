import { randomUUID } from "node:crypto";
import type { OrderEvent } from "@/lib/contracts";
import { routes } from "@/lib/contracts";
import { customerOrderEvent, customerOrderShortNumber } from "@/lib/customer-orders";
import { publicOrderEvent } from "./order-events";
import { database } from "./db";
import { createPartnerEmailTransport } from "./partner-email";

type Message = { email: string; subject: string; text: string; messageId: string };
type Sender = (message: Message) => Promise<void>;
type Claim = { event_id: number; lease: string; attempts: number };
type Delivery = Parameters<typeof publicOrderEvent>[0] & {
  order_id: string; verified_email: string; current_stage: string; current_plan: string | null;
};

const maxAttempts = 6;
const leaseTime = 5 * 60_000;

async function sendSmtp({ email, ...message }: Message) {
  const { from, transport } = createPartnerEmailTransport();
  try {
    await transport.sendMail({ from, to: { name: "", address: email }, ...message });
  } finally {
    transport.close();
  }
}

function claimNext(): Claim | undefined {
  const now = Date.now();
  // Reserve one message atomically. SMTP runs outside the SQLite transaction.
  // Expired leases recover a worker crash using the same SMTP Message-ID.
  return database().prepare(`UPDATE fulfillment_mail SET state='sending',lease=?,attempts=attempts+1,available_at=?
    WHERE event_id=(
      SELECT event_id FROM fulfillment_mail WHERE state IN ('pending','retry','sending') AND available_at<=?
      ORDER BY available_at,event_id LIMIT 1
    ) RETURNING event_id,lease,attempts`).get(randomUUID(), now + leaseTime, now) as Claim | undefined;
}

function readDelivery(claim: Claim) {
  const row = database().prepare(`SELECT h.*,h.created_at AS at,p.verified_email,
      f.stage AS current_stage,f.planned_ship_at AS current_plan
    FROM fulfillment_history h JOIN orders o ON o.id=h.order_id
      JOIN partners p ON p.identity_id=o.buyer_partner_id
      JOIN order_fulfillment f ON f.order_id=o.id
      LEFT JOIN customer_preferences c ON c.owner_id=o.buyer_partner_id
    WHERE h.id=? AND p.verified_email IS NOT NULL AND COALESCE(c.order_notifications,1)=1
      AND CASE WHEN json_valid(o.checkout) THEN json_extract(o.checkout,'$.mode') END='live'`)
    .get(claim.event_id) as Delivery | undefined;
  if (!row) return;
  if (row.current_stage === "cancelled" && row.stage !== "cancelled") return;
  const event: OrderEvent = publicOrderEvent(row);
  // A retry must not tell someone that a parcel still awaits dispatch after
  // it has left the workshop, or quote a date that has since been replaced.
  if (["plan","delay","overdue"].includes(event.kind) && row.current_plan !== row.planned) return;
  if (["shipped","delivered"].includes(row.current_stage) && !["shipped","delivered"].includes(event.stage)) return;
  if (row.current_stage === "delivered" && event.stage === "shipped") return;
  if (event.kind === "stage" && event.planned !== row.current_plan) delete event.planned;
  if (claim.attempts > 1 && event.stage !== row.current_stage) return;
  return { row, event };
}

function messageFor(row: Delivery, event: OrderEvent): Message {
  const origin = new URL(process.env.DROPZONE_PUBLIC_ORIGIN ?? "");
  if (origin.protocol !== "https:" || origin.username || origin.password) throw new Error("Missing public HTTPS origin");
  const { title, detail } = customerOrderEvent(event);
  const number = customerOrderShortNumber(row.order_id);
  const message = [
    "Заказ №" + number + " · " + title, detail,
    "Открыть заказ в кабинете\n" + origin.origin + routes.customerOrder(row.order_id),
    "Настроить уведомления\n" + origin.origin + routes.customerProfile("notifications"),
  ].filter(Boolean).join("\n\n");
  return {
    email: row.verified_email, subject: title + " · №" + number, text: message,
    messageId: "<order." + row.order_id + "." + event.id + "@" + origin.hostname + ">",
  };
}

export async function processOrderMail(send: Sender = sendSmtp) {
  const result = { sent: 0, skipped: 0, retry: 0, failed: 0 };
  if (process.env.DROPZONE_ORDER_EMAIL !== "enabled" || process.env.DROPZONE_CHECKOUT_MODE !== "live") return result;
  const db = database();
  const finish = db.prepare(`UPDATE fulfillment_mail SET state=?,available_at=?,lease=NULL,sent_at=?
    WHERE event_id=? AND lease=? AND state='sending'`);
  for (let count = 0; count < 20; count++) {
    const claim = claimNext();
    if (!claim) break;
    let state: keyof typeof result;
    try {
      const delivery = readDelivery(claim);
      if (delivery) {
        await send(messageFor(delivery.row, delivery.event));
        state = "sent";
      } else state = "skipped";
    } catch {
      // Do not persist provider responses or recipient addresses in logs.
      state = claim.attempts < maxAttempts ? "retry" : "failed";
    }
    const now = Date.now();
    const due = state === "retry" ? now + 60_000 * 2 ** (claim.attempts - 1) : now;
    if (finish.run(state, due, state === "sent" ? now : null, claim.event_id, claim.lease).changes) result[state]++;
  }
  return result;
}

