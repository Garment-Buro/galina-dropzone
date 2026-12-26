import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { AdminInboxItem } from "@/lib/production/adminTypes";
import { labels, type Station } from "@/lib/production/types";
import { ticketStatuses } from "@/lib/support/ticketStatuses";
import { transaction } from "./db";
import { RequestError } from "./errors";
import { supportDatabase } from "./support-db";
import { storeTicketFiles, ticketDownload, ticketFiles, ticketPayload, type TicketUpload } from "./support-attachments";
import { getPartner, partnerSessionCookie } from "./partners";
import { problemTargets, resolveProblem } from "./production/workflow";

type Actor = { role: "customer"; owner: string } | { role: "admin"; id: number };
type Ticket = AdminInboxItem & { order_reference: string | null; initial_author: string };
type Kind = Ticket["kind"];
const open = (status: string) => status === "new" || status === "in_progress";
const now = () => new Date().toISOString();
const id = z.int().positive();
const create = z.strictObject({
  subject: z.string().trim().min(1).max(255), message: z.string().trim().min(3).max(5000),
  order_id: z.union([id, z.string().min(1).max(128)]).nullish(), customer_user_id: id.nullish(),
});
const reply = z.strictObject({
  expected_version: id, message: z.string().trim().min(1).max(5000),
  visibility: z.enum(["public", "internal"]).default("public"),
});
const patch = z.strictObject({
  expected_version: id, status: z.enum(["new", "in_progress", "resolved", "closed"]),
  priority: z.enum(["low", "normal", "high", "critical"]),
  assigned_to_user_id: id.nullable(), admin_note: z.string().trim().max(5000).nullable(),
});
const route = z.strictObject({ expected_version: id, target: z.string().min(1).max(64), comment: z.string().trim().min(3).max(1000) });

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
}

function integer(value: string | null, fallback: number, max = 10_000_000) {
  const num = value === null ? fallback : Number(value);
  return Number.isSafeInteger(num) && num >= 0 ? Math.min(num, max) : fallback;
}

function count(kind: Kind) {
  return Number(supportDatabase().prepare("SELECT count(*) n FROM support_tickets WHERE kind = ? AND status IN ('new','in_progress')")
    .get(kind)?.n);
}

export const supportCount = () => count("support");
export const problemCount = () => count("production_problem");

export function clientTicketCount(userId: number) {
  return Number(supportDatabase().prepare(`SELECT count(*) n FROM support_tickets t JOIN partners p ON p.identity_id=t.owner_id
    WHERE p.rowid=? AND t.kind='support'`).get(userId)?.n);
}

export function supportForClient(userId: number, cursor?: string | null, limit = 24) {
  const offset = integer(cursor ?? null, 0);
  const size = Math.max(1, Math.min(100, limit));
  const rows = supportDatabase().prepare(`SELECT t.id, t.subject, t.status, t.priority, o.rowid order_id, t.created_at, t.updated_at
    FROM support_tickets t JOIN partners p ON p.identity_id=t.owner_id LEFT JOIN orders o ON o.id=t.order_id
    WHERE p.rowid=? AND t.kind='support' ORDER BY t.id DESC LIMIT ? OFFSET ?`).all(userId, size + 1, offset);
  return { items: rows.slice(0, size), next_cursor: rows.length > size ? String(offset + size) : null, total: clientTicketCount(userId) };
}

// This insert participates in the same transaction that stops the unit.
export function createProductionProblem({ orderId, unitId, staffId, note, station }: {
  orderId: string; unitId: number; staffId: number; note: string; station?: string;
}): number {
  const db = supportDatabase();
  const unit = db.prepare(`SELECT i.name FROM production_units u JOIN order_items i ON i.id=u.line_id
    WHERE u.id=? AND i.order_id=?`).get(unitId, orderId);
  if (!unit) throw new RequestError("Изделие не найдено.", 404);
  const stamp = now();
  return Number(db.prepare(`INSERT INTO support_tickets(kind,order_id,production_unit_id,station,subject,message,
    initial_author,staff_id,priority,created_at,updated_at) VALUES ('production_problem',?,?,?,?,?,'employee',?,'high',?,?)`)
    .run(orderId, unitId, station ?? null, `Изделие №${unitId} · ${unit.name}`, note, staffId, stamp, stamp).lastInsertRowid);
}

const joined = `FROM support_tickets t LEFT JOIN orders o ON o.id=t.order_id
  LEFT JOIN partners p ON p.identity_id=t.owner_id LEFT JOIN partner_credentials c ON c.partner_id=t.owner_id`;
const reportName = `coalesce(c.name, p.display_name, p.verified_email, 'Сотрудник №' || t.staff_id)`;
const customerColumns = `t.id, t.kind, t.subject, t.status, t.version, t.created_at, t.updated_at,
  o.rowid order_id, t.order_id order_reference`;
const staffColumns = `${customerColumns}, t.message, t.initial_author, t.priority, p.rowid reporter_user_id,
  ${reportName} reporter_name, coalesce(p.verified_email,c.email) reporter_email,
  CASE WHEN t.kind='support' AND NOT coalesce(json_extract(o.checkout,'$.anotherRecipient'),0)
    THEN json_extract(o.checkout,'$.recipient.phone') END reporter_phone,
  CASE WHEN t.kind='production_problem' THEN o.rowid END project_id, t.production_unit_id, t.station,
  t.assigned_to_user_id, t.admin_note, t.resolved_at`;

function scope(actor: Actor) {
  return actor.role === "customer" ? { sql: "t.kind='support' AND t.owner_id=?", args: [actor.owner] }
    : { sql: "1", args: [] };
}

function getTicket(actor: Actor, ticketId: number): Ticket {
  const filter = scope(actor);
  const ticket = supportDatabase().prepare(`SELECT ${staffColumns} ${joined} WHERE t.id=? AND ${filter.sql}`)
    .get(ticketId, ...filter.args) as Ticket | undefined;
  if (!ticket) throw new RequestError("Обращение не найдено.", 404);
  return ticket;
}

function list(actor: Actor, kind: Kind, params: URLSearchParams) {
  const filters = scope(actor);
  const where = [filters.sql, "t.kind=?"];
  const args: (string | number)[] = [...filters.args, kind];
  const staff = actor.role === "admin";
  const offset = integer(params.get("offset"), 0);
  const limit = Math.max(1, integer(params.get("limit"), 30, 100));
  const sort = staff ? params.get("sort") : "updated_at";
  const direction = staff && params.get("direction") === "asc" ? "ASC" : "DESC";
  const column = sort === "priority" ? "CASE t.priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'normal' THEN 2 ELSE 1 END"
    : sort === "status" ? "t.status" : sort === "reporter" ? "reporter_name" : sort === "updated_at" ? "t.updated_at" : "t.created_at";
  if (actor.role === "admin") {
    const queue = params.get("queue");
    if (["active", "mine", "unassigned", "waiting"].includes(queue ?? "")) {
      where.push("t.status IN ('new','in_progress')");
      if (queue === "mine") {
        where.push("t.assigned_to_user_id=?");
        args.push(actor.id);
      }
      if (queue === "unassigned") where.push("t.assigned_to_user_id IS NULL");
      if (queue === "waiting") where.push("coalesce(last.author_role,t.initial_author)='customer'");
    }
    for (const key of ["status", "priority"]) {
      const value = params.get(key);
      if (value) { where.push(`t.${key}=?`); args.push(value); }
    }
    const query = params.get("q")?.trim().toLowerCase().slice(0, 255);
    if (query) {
      // SQLite lower() is ASCII-only, so keep Cyrillic search in JS.
      where.push(`(support_contains(t.subject || ' ' || t.message || ' ' || coalesce(${reportName},'') ||
        ' ' || coalesce(p.verified_email,c.email,'') || ' ' || t.id || ' ' || coalesce(o.rowid,'') || ' ' || coalesce(t.order_id,''), ?)
        OR EXISTS (SELECT 1 FROM support_messages m WHERE m.ticket_id=t.id AND support_contains(m.body, ?)))`);
      args.push(query, query);
    }
  }
  // Private notes and status events must neither replace the public preview
  // nor mark a customer question as answered.
  const rows = supportDatabase().prepare(`SELECT ${staff ? staffColumns : customerColumns},
      ${staff ? `substr(coalesce(last.body,t.message),1,180) preview, coalesce(last.author_role,t.initial_author) preview_author` :
        `CASE WHEN coalesce((SELECT max(m.id) FROM support_messages m
          WHERE m.ticket_id=t.id AND m.visibility='public' AND m.author_role='admin'),
          CASE WHEN t.initial_author='admin' THEN 0 ELSE -1 END) > t.customer_read_message_id
          THEN 1 ELSE 0 END has_unread`}
    ${joined}
    LEFT JOIN support_messages last ON last.id=(
      SELECT m.id FROM support_messages m WHERE m.ticket_id=t.id AND m.visibility='public'
        AND m.author_role!='system' ORDER BY m.id DESC LIMIT 1
    )
    WHERE ${where.join(" AND ")} ORDER BY ${column} ${direction}, t.id ${direction} LIMIT ? OFFSET ?`)
    .all(...args, limit + 1, offset);
  return { items: rows.slice(0, limit).map((row: Record<string, unknown>) => staff
    ? row : { ...row, has_unread: Boolean(row.has_unread) }),
    next_offset: rows.length > limit ? offset + limit : null,
    ...(!staff ? { total: Number(supportDatabase().prepare(`SELECT count(*) n FROM support_tickets t WHERE ${filters.sql} AND t.kind=?`)
      .get(...filters.args, kind)?.n) } : {}) };
}

function ticketOrder(ticket: Ticket) {
  if (!ticket.order_id || ticket.kind !== "support") return null;
  const db = supportDatabase();
  // A gift recipient is a different person. Show the buyer's own details
  // in support, keeping the shipping contact inside order fulfillment.
  const order = db.prepare(`SELECT o.rowid id,p.rowid user_id,o.status,
    CASE WHEN json_extract(o.checkout,'$.anotherRecipient') THEN p.display_name
      ELSE coalesce(json_extract(o.checkout,'$.recipient.name'),p.display_name) END customer,
    p.verified_email email, CASE WHEN NOT coalesce(json_extract(o.checkout,'$.anotherRecipient'),0)
      THEN json_extract(o.checkout,'$.recipient.phone') END phone FROM orders o
    LEFT JOIN partners p ON p.identity_id=o.buyer_partner_id WHERE o.rowid=?`).get(ticket.order_id);
  const items = db.prepare(`SELECT name title, size, color, quantity FROM order_items WHERE order_id=? ORDER BY id`).all(ticket.order_reference);
  return { ...order, items };
}

function detail(actor: Actor, ticket: Ticket, after = 0) {
  const staff = actor.role === "admin";
  if (!staff) {
    supportDatabase().prepare(`UPDATE support_tickets SET customer_read_message_id=max(customer_read_message_id,coalesce(
      (SELECT max(id) FROM support_messages WHERE ticket_id=? AND author_role='admin' AND visibility='public'),
      CASE WHEN initial_author='admin' THEN 0 ELSE -1 END)) WHERE id=?`).run(ticket.id, ticket.id);
  }
  const rows = supportDatabase().prepare(`SELECT id,body,author_role,visibility,created_at FROM support_messages
    WHERE ticket_id=? AND id>? AND (? OR visibility='public') ORDER BY id LIMIT 51`)
    .all(ticket.id, after, Number(staff));
  const messages = rows.slice(0, 50).map(row => ({ ...row, attachments: ticketFiles(ticket.id, Number(row.id)) }));
  const { id, kind, subject, message, initial_author, status, version, order_id, order_reference, created_at, updated_at } = ticket;
  // Whitelist the customer representation. Even the initial response after
  // a mutation must exclude private notes, assignment and CRM-only contacts.
  const allowed = staff ? { ...ticket, order: ticketOrder(ticket) }
    : { id, kind, subject, message, initial_author, status, version, order_id, order_reference, created_at, updated_at };
  const routing_targets = staff && ticket.production_unit_id && open(status)
    ? problemTargets(ticket.production_unit_id).map((value: string) => ({
      value, label: value === "resume" ? "Продолжить текущий этап" : labels[value as Station] ?? value,
    })) : undefined;
  return { ...allowed, messages, routing_targets, attachments: ticketFiles(id, null),
    next_after: rows.length > 50 ? rows[49].id : null };
}

function createTicket(actor: Actor, data: unknown, files: TicketUpload[]) {
  const payload = create.parse(data);
  const db = supportDatabase();
  const order = payload.order_id == null ? undefined : db.prepare(
    typeof payload.order_id === "number" ? "SELECT id, buyer_partner_id FROM orders WHERE rowid=?"
      : "SELECT id, buyer_partner_id FROM orders WHERE id=?",
  ).get(payload.order_id);
  const owner = actor.role === "customer" ? actor.owner : payload.customer_user_id
    ? db.prepare("SELECT identity_id FROM partners WHERE rowid=? AND verified_email IS NOT NULL").get(payload.customer_user_id)?.identity_id
    : order?.buyer_partner_id;
  if (typeof owner !== "string" || (payload.order_id != null && (!order || order.buyer_partner_id !== owner))) {
    throw new RequestError("Не удалось найти выбранный заказ или профиль.", 404);
  }
  if (actor.role === "customer" && payload.customer_user_id != null) throw new RequestError("Выбери свой заказ.", 403);
  const stamp = now();
  const ticketId = Number(db.prepare(`INSERT INTO support_tickets(kind,owner_id,order_id,subject,message,
    initial_author,staff_id,created_at,updated_at) VALUES ('support',?,?,?,?,?,?,?,?)`)
    .run(owner, order?.id ?? null, payload.subject, payload.message, actor.role, actor.role === "admin" ? actor.id : null, stamp, stamp)
    .lastInsertRowid);
  storeTicketFiles(ticketId, null, files);
  return detail(actor, getTicket(actor, ticketId));
}

// Record the request and its sample decision in one transaction, including the actual buyer link.
export function sampleChangeTicket(owner:string,orderId:string,name:string,comment:string) {
  return createTicket({role:"customer",owner},{
    order_id:orderId,subject:"Правки образца · "+name,message:"Комментарий автора\n"+comment
  },[]).id;
}

function checkVersion(ticket: Ticket, expected: number) {
  if (ticket.version !== expected) throw new RequestError("Обращение обновилось. Проверь переписку и повтори действие.", 409);
}

function message(actor: Actor, ticket: Ticket, data: unknown, files: TicketUpload[]) {
  const payload = reply.parse(data);
  checkVersion(ticket, payload.expected_version);
  if (actor.role === "customer" && payload.visibility !== "public") throw new RequestError("Недоступная видимость.", 403);
  const db = supportDatabase();
  const visibility = ticket.kind === "production_problem" ? "internal" : payload.visibility;
  const stamp = now();
  const entry = db.prepare(`INSERT INTO support_messages(ticket_id,author_role,staff_id,visibility,body,created_at)
    VALUES (?,?,?,?,?,?)`).run(ticket.id, actor.role, actor.role === "admin" ? actor.id : null, visibility, payload.message, stamp);
  storeTicketFiles(ticket.id, Number(entry.lastInsertRowid), files);
  const status = actor.role === "customer" && !open(ticket.status) ? "new"
    : actor.role === "admin" && visibility === "public" && ticket.status === "new" ? "in_progress" : ticket.status;
  db.prepare(`UPDATE support_tickets SET version=version+1,status=?,updated_at=?,resolved_at=? WHERE id=?`)
    .run(status, stamp, open(status) ? null : ticket.resolved_at, ticket.id);
}

function update(staffId: number, ticket: Ticket, data: unknown, routing: boolean) {
  const decision = routing ? route.parse(data) : null;
  const payload = decision ? {
    expected_version: decision.expected_version, status: "resolved", priority: ticket.priority,
    assigned_to_user_id: ticket.assigned_to_user_id ?? staffId, admin_note: ticket.admin_note || decision.comment,
  } : patch.parse(data);
  checkVersion(ticket, payload.expected_version);
  if (payload.assigned_to_user_id && payload.assigned_to_user_id !== staffId && payload.assigned_to_user_id !== ticket.assigned_to_user_id) {
    throw new RequestError("Можно назначить себя или снять назначение.");
  }
  if (decision && (!ticket.production_unit_id || !open(ticket.status))) throw new RequestError("Производственная проблема не активна.", 409);
  if (ticket.production_unit_id) {
    if (!open(ticket.status) && open(payload.status)) throw new RequestError("Сообщи о новой проблеме из терминала.", 409);
    if (open(ticket.status) && !open(payload.status)) {
      if (!decision) throw new RequestError("Выберите участок и укажите решение по изделию.", 409);
      if (!problemTargets(ticket.production_unit_id).includes(decision.target)) {
        throw new RequestError("Выбранный участок недоступен.", 409);
      }
      resolveProblem(ticket.production_unit_id, staffId, decision.comment, decision.target);
    }
  }
  const db = supportDatabase();
  const stamp = now();
  db.prepare(`UPDATE support_tickets SET version=version+1, status=?, priority=?, assigned_to_user_id=?,
    admin_note=?, updated_at=?, resolved_at=? WHERE id=?`).run(payload.status, payload.priority, payload.assigned_to_user_id,
    payload.admin_note, stamp, open(payload.status) ? null : ticket.resolved_at ?? stamp, ticket.id);
  if (payload.status !== ticket.status) {
    const event = `Статус изменён · ${ticketStatuses[payload.status]}`;
    db.prepare(`INSERT INTO support_messages(ticket_id,author_role,staff_id,visibility,body,created_at)
      VALUES (?,'system',?,?,?,?)`).run(ticket.id, staffId, ticket.kind === "support" ? "public" : "internal",
      decision ? `${event}. ${decision.comment}` : event, stamp);
  }
}

// Only signal revisions. The normal authenticated detail request still
// enforces visibility, including after logout or a change of staff session.
function ticketEvents(request: NextRequest, ticket: Ticket) {
  const version = supportDatabase().prepare("SELECT version FROM support_tickets WHERE id=?");
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let previous = 0;
      let ticks = 0;
      let closed = false;
      const timer = setInterval(tick, 1500);
      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        request.signal.removeEventListener("abort", stop);
        try { controller.close(); } catch { /* reader cancelled */ }
      };
      function tick() {
        try {
          // Re-authorize periodically via EventSource's automatic reconnect.
          if (request.signal.aborted || ++ticks > 120) return stop();
          const next = Number(version.get(ticket.id)?.version);
          if (!next) return stop();
          if (next !== previous || ticks % 10 === 0) {
            controller.enqueue(encoder.encode(`retry: 1500\ndata: ${next}\n\n`));
            previous = next;
          }
        } catch { stop(); }
      }
      request.signal.addEventListener("abort", stop, { once: true });
      tick();
    },
    cancel() { stop(); },
  });
  return new Response(stream, { headers: {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "private, no-store, no-transform",
    "X-Accel-Buffering": "no",
  } });
}

async function handle(request: NextRequest, path: string[], actor: Actor, kind: Kind): Promise<Response> {
  const { method } = request;
  if (method !== "GET") {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    const expected = process.env.DROPZONE_PUBLIC_ORIGIN ? new URL(process.env.DROPZONE_PUBLIC_ORIGIN).origin
      : host ? `${request.nextUrl.protocol}//${host}` : request.nextUrl.origin;
    if ((origin && origin !== expected) || request.headers.get("sec-fetch-site") === "cross-site") {
      throw new RequestError("Отправь сообщение со страницы пилота.", 403);
    }
  }
  const params = request.nextUrl.searchParams;
  supportDatabase();
  if (!path.length) {
    if (method === "GET") return json(list(actor, kind, params));
    if (method === "POST" && kind === "support") {
      const { data, files } = await ticketPayload(request);
      return json(transaction(() => createTicket(actor, data, files)), 201);
    }
  } else {
    const ticketId = id.parse(Number(path[0]));
    const ticket = getTicket(actor, ticketId);
    if (ticket.kind !== kind) throw new RequestError("Проблема не найдена.", 404);
    if (method === "GET") {
      if (path.length === 2 && path[1] === "events") return ticketEvents(request, ticket);
      if (path.length === 1) return json(detail(actor, ticket, integer(params.get("after"), 0)));
      if (path.length === 3 && path[1] === "files") return ticketDownload(ticketId, id.parse(Number(path[2])), actor.role === "admin");
    }
    const send = method === "POST" && path.length === 2 && path[1] === "messages";
    const routing = method === "POST" && path.length === 2 && path[1] === "route";
    if (send || (actor.role === "admin" && (routing || (method === "PATCH" && path.length === 1)))) {
      const { data, files } = await ticketPayload(request);
      if (!send && files.length) throw new RequestError("Вложения доступны в сообщениях.");
      // Re-read after the upload, inside BEGIN IMMEDIATE. Status, history,
      // files and any production routing decision commit as a single unit.
      return json(transaction(() => {
        const current = getTicket(actor, ticketId);
        if (send) message(actor, current, data, files);
        else if (actor.role === "admin") update(actor.id, current, data, routing);
        return detail(actor, getTicket(actor, ticketId));
      }));
    }
  }
  throw new RequestError("Действие недоступно.", 404);
}

function failure(reason: unknown) {
  if (reason instanceof RequestError) return json({ detail: reason.message }, reason.status);
  if (reason instanceof z.ZodError) return json({ detail: "Проверь данные обращения." }, 400);
  console.error("Не удалось обработать обращение", reason);
  return json({ detail: "Не удалось выполнить действие. Повтори попытку." }, 500);
}

export async function staffTickets(request: NextRequest, path: string[], staffId: number): Promise<Response | null> {
  if (path[0] !== "support" && path[0] !== "problems") return null;
  try {
    return await handle(request, path.slice(1), { role: "admin", id: staffId }, path[0] === "support" ? "support" : "production_problem");
  } catch (reason) { return failure(reason); }
}

export async function customerTickets(request: NextRequest, path: string[]) {
  try {
    const buyer = getPartner(request.cookies.get(partnerSessionCookie)?.value);
    if (!buyer?.verifiedEmail) throw new RequestError("Войди по почте, чтобы открыть обращения.", 401);
    return await handle(request, path, { role: "customer", owner: buyer.identityId }, "support");
  } catch (reason) { return failure(reason); }
}
