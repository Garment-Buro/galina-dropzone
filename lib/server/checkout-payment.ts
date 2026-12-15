import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { reservationMinutes } from "./batches";
import { checkoutMode, checkoutSetting, checkoutStore, parseProvider, providerRequest, providerUrl } from "./checkout-store";
import { getCustomerOrder, payOrder } from "./commerce";
import { transaction } from "./db";
import { RequestError } from "./errors";
import { updateFulfillment } from "./fulfillment";
import { freezeOrderImages } from "./design-previews";

export type PaymentInfo = {
  orderId: string; status: "pending" | "paid" | "cancelled" | "attention";
  providerId?: string; detail?: string; demo: boolean; refunded: number;
};
type PaymentRow = {
  order_id: string; provider_id: string | null; idempotency_key: string; status: PaymentInfo["status"];
  request: string; detail: string | null; created_at: number;
};
type RefundRow = {
  order_id: string; provider_id: string | null; operation_id: string; status: string; amount: number; created_at: number;
};
const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const amount = z.object({ currency: z.literal("RUB"), value: z.string().regex(/^\d+\.\d{2}$/) });
const paymentData = z.object({
  id, status: z.enum(["pending", "waiting_for_capture", "succeeded", "canceled"]), paid: z.boolean(),
  test: z.boolean(), amount, metadata: z.object({ order_id: z.string() }),
  confirmation: z.object({ confirmation_url: z.url({ protocol: /^https$/ }) }).optional(),
});
const refundData = z.object({ id, payment_id: id, status: z.enum(["succeeded", "canceled", "pending"]), amount });

export function checkoutOrder(orderId: string, owner?: string) {
  const row = checkoutStore().prepare("SELECT buyer_partner_id FROM orders WHERE id=?").get(orderId);
  if (!row?.buyer_partner_id || (owner && owner !== row.buyer_partner_id)) throw new RequestError("Заказ не найден.", 404);
  const buyer = String(row.buyer_partner_id);
  const order = getCustomerOrder(orderId, buyer);
  return { order, buyer };
}

function checkMode(mode?: string) {
  if (mode !== checkoutMode()) throw new RequestError("Этот заказ создан в другом режиме оплаты.", 409);
}

function current(orderId: string) {
  return checkoutStore().prepare("SELECT * FROM checkout_payments WHERE order_id=?").get(orderId) as PaymentRow | undefined;
}

function refundedTotal(orderId: string, includePending = false) {
  return Number(checkoutStore().prepare(`SELECT COALESCE(SUM(amount),0) AS total FROM checkout_refunds
    WHERE order_id=? AND (status='succeeded' OR (?=1 AND status='pending'))`).get(orderId, Number(includePending))!.total);
}

export function paymentInfo(orderId: string): PaymentInfo {
  const { order } = checkoutOrder(orderId);
  const row = current(orderId);
  const status = order.status === "paid" ? "paid" : row?.status ?? (order.fulfillment.stage === "cancelled" ? "cancelled" : "pending");
  return {
    orderId, status, detail: row?.detail ?? undefined, providerId: row?.provider_id ?? undefined,
    demo: order.checkout?.mode === "demo", refunded: refundedTotal(orderId),
  };
}

function credentials() {
  const secret = checkoutSetting("YOOKASSA_SECRET_KEY");
  const expected = checkoutMode() === "sandbox" ? "test_" : "live_";
  if (!secret.startsWith(expected)) throw new RequestError("Ключ оплаты не соответствует режиму магазина.", 503);
  return "Basic " + Buffer.from(checkoutSetting("YOOKASSA_SHOP_ID") + ":" + secret).toString("base64");
}

async function yookassa(path: string, request?: string, key?: string) {
  return parseProvider(await providerRequest(providerUrl("YOOKASSA") + path, {
    method: request ? "POST" : "GET",
    headers: {
      "Authorization": credentials(), "Content-Type": "application/json",
      ...(key && { "Idempotence-Key": key }),
    },
    body: request,
  }));
}

// YooKassa retains idempotency keys for 24 hours. An ambiguous timeout never
// authorizes a fresh payment or a fresh refund after that window.
function retryable(started: number) {
  if (Date.now() - started > 23 * 3600_000) throw new RequestError("Проверьте операцию в кабинете ЮKassa.", 409);
}

function returnOrigin() {
  const origin = checkoutSetting("PUBLIC_ORIGIN");
  if (!(checkoutMode() === "sandbox" && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) && !/^https:\/\/[\w.-]+(:\d+)?$/.test(origin)) {
    throw new RequestError("Проверьте адрес возврата после оплаты.", 503);
  }
  return origin;
}

export function checkPaymentSettings() {
  if (checkoutMode() !== "demo") {
    credentials();
    returnOrigin();
  }
}

function preparePayment(orderId: string, owner: string) {
  const { order } = checkoutOrder(orderId, owner);
  checkMode(order.checkout?.mode);
  if (checkoutMode() === "demo") throw new RequestError("Оплата через ЮKassa отключена.", 409);
  if (order.status === "paid" || order.fulfillment.stage === "cancelled") throw new RequestError("Оплата этого заказа закрыта.", 409);
  if (!(Date.parse(order.createdAt) + reservationMinutes * 60_000 > Date.now())) {
    throw new RequestError("Время оплаты истекло. Проверьте статус или оформите заказ заново.", 409);
  }
  const row = current(orderId);
  if (row && row.status !== "cancelled") return row;
  credentials();
  const request = JSON.stringify({
    amount: { value: order.total.toFixed(2), currency: "RUB" },
    capture: true,
    payment_method_data: { type: order.checkout?.payment === "sbp" ? "sbp" : "bank_card" },
    confirmation: { type: "redirect", return_url: returnOrigin() + "/checkout/" + orderId },
    description: "Garment Buro · заказ " + orderId, metadata: { order_id: orderId },
  });
  const now = Date.now();
  // Only a terminal cancellation permits a second attempt on this order.
  checkoutStore().prepare(`INSERT INTO checkout_payments(order_id,idempotency_key,status,request,created_at,checked_at)
    VALUES(?,?,'pending',?,?,?) ON CONFLICT(order_id) DO UPDATE SET
    provider_id=NULL,idempotency_key=excluded.idempotency_key,status='pending',request=excluded.request,
    created_at=excluded.created_at,checked_at=excluded.checked_at,detail=NULL WHERE status='cancelled'`)
    .run(orderId, randomUUID(), request, now, now);
  return current(orderId)!;
}

function mark(row: PaymentRow, status: PaymentInfo["status"], detail?: string, providerId?: string) {
  checkoutStore().prepare(`UPDATE checkout_payments SET provider_id=COALESCE(provider_id,?),status=?,detail=?,checked_at=?
    WHERE order_id=? AND idempotency_key=? AND status NOT IN ('paid','cancelled')`)
    .run(providerId ?? null, status, detail ?? null, Date.now(), row.order_id, row.idempotency_key);
}

async function verifyPayment(row: PaymentRow, acceptLate = false): Promise<{ payment: PaymentInfo; redirect?: string }> {
  const orderId = row.order_id;
  const { order, buyer } = checkoutOrder(orderId);
  checkMode(order.checkout?.mode);
  let response: unknown;
  try {
    if (!row.provider_id) retryable(row.created_at);
    response = row.provider_id
      ? await yookassa("/payments/" + row.provider_id)
      : await yookassa("/payments", row.request, row.idempotency_key);
  } catch (error) {
    // Preserve the key for an exact retry if the first response was lost.
    checkoutStore().prepare("UPDATE checkout_payments SET checked_at=?, detail=? WHERE idempotency_key=? AND status='pending'")
      .run(Date.now(), "Не удалось связаться с ЮKassa. Нужна повторная сверка.", row.idempotency_key);
    if (!row.provider_id && Date.now() - row.created_at > 23 * 3600_000) mark(row, "attention", "Нужна ручная сверка в ЮKassa.");
    throw error;
  }
  const data = paymentData.safeParse(response).data;
  const active = current(orderId)!;
  // A slow redirect or webhook can complete after another terminal response.
  if (active.idempotency_key !== row.idempotency_key || ["paid", "cancelled"].includes(active.status)) {
    return { payment: paymentInfo(orderId) };
  }
  if (!data || (active.provider_id && active.provider_id !== data.id) || data.metadata.order_id !== orderId ||
    data.amount.value !== order.total.toFixed(2) || data.test !== (checkoutMode() === "sandbox")) {
    mark(row, "attention", "Данные платежа не совпали с заказом. Требуется сверка.");
    throw new RequestError("Не удалось сверить платёж. Обратитесь в поддержку.", 409);
  }
  if (data.status === "succeeded" && data.paid) {
    // Persist the provider ID before applying stock and commissions. payOrder
    // is itself transactional and idempotent on a repeated confirmation.
    mark(row, "attention", "Платёж получен. Необходимо проверить резерв заказа.", data.id);
    const expired = Date.parse(order.createdAt) + reservationMinutes * 60_000 <= Date.now();
    if (!refundedTotal(orderId, true) && (!expired || acceptLate)) {
      try {
        payOrder(orderId, undefined, buyer, acceptLate);
        mark(row, "paid", undefined, data.id);
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        mark(row, "attention", error.message, data.id);
        if (acceptLate) throw error;
      }
    } else if (refundedTotal(orderId, true)) mark(row, "attention", "По платежу начат возврат.", data.id);
  } else if (data.status === "canceled" && !data.paid) {
    mark(row, "cancelled", "Платёж отменён. Можно повторить оплату в пределах срока резерва.", data.id);
  } else if (data.status === "pending" && !data.paid) {
    if (active.status === "pending") mark(row, "pending", undefined, data.id);
  } else {
    mark(row, "attention", "Проверьте статус списания в ЮKassa.", data.id);
  }
  const payment = paymentInfo(orderId);
  return { payment, redirect: payment.status === "pending" ? data.confirmation?.confirmation_url : undefined };
}

export async function startPayment(orderId: string, owner: string) {
  const { order } = checkoutOrder(orderId, owner);
  checkMode(order.checkout?.mode);
  // Order creation can commit before both previews and print files finish.
  // Retry that idempotent step before even creating a payment attempt.
  if (order.status === "pending" && order.fulfillment.stage !== "cancelled" && checkoutMode() !== "demo") {
    await freezeOrderImages(order.items, owner);
  }
  const row = transaction(() => preparePayment(orderId, owner));
  if (row.status !== "pending") return { payment: paymentInfo(orderId) };
  return verifyPayment(row);
}

export async function refreshPayment(orderId: string): Promise<PaymentInfo> {
  const row = current(orderId);
  if (!row || row.status === "paid" || row.status === "cancelled") return paymentInfo(orderId);
  return (await verifyPayment(row)).payment;
}

export async function acceptLatePayment(orderId: string) {
  const row = current(orderId);
  if (row?.status !== "attention" || !row.provider_id || refundedTotal(orderId, true)) {
    throw new RequestError("Этот платёж нельзя принять вручную.", 409);
  }
  return (await verifyPayment(row, true)).payment;
}

export async function refundPayment(orderId: string, operationId: string, value: number, cancelActor?: string): Promise<{ status: string; id: string }> {
  const { order } = checkoutOrder(orderId);
  checkMode(order.checkout?.mode);
  if (!operationId?.trim() || operationId.length > 200 || !Number.isSafeInteger(value) || value <= 0) {
    throw new RequestError("Проверьте номер операции и сумму возврата.");
  }
  const payment = paymentInfo(orderId);
  if (payment.status !== "paid") {
    // Late payments remain refundable, even when stock could not be secured.
    const row = current(orderId);
    if (!row?.provider_id || row.status !== "attention") throw new RequestError("Платёж не подтверждён.", 409);
    const fresh = paymentData.safeParse(await yookassa("/payments/" + row.provider_id)).data;
    if (!fresh?.paid || fresh.status !== "succeeded" || fresh.id !== row.provider_id || fresh.metadata.order_id !== orderId ||
      fresh.amount.value !== order.total.toFixed(2) || fresh.test !== (checkoutMode() === "sandbox")) {
      throw new RequestError("Платёж не подтверждён.", 409);
    }
  }
  if (!payment.demo && !payment.providerId) throw new RequestError("Не найден платёж в ЮKassa.", 409);
  const refund = transaction(db => {
    const prior = db.prepare("SELECT * FROM checkout_refunds WHERE operation_id=?").get(operationId) as RefundRow | undefined;
    if (prior) {
      if (prior.order_id !== orderId || prior.amount !== value) throw new RequestError("Номер возврата уже используется.", 409);
      return prior;
    }
    if (refundedTotal(orderId, true) + value > order.total) throw new RequestError("Сумма возврата превышает остаток платежа.", 409);
    const now = Date.now();
    if (cancelActor) {
      if (refundedTotal(orderId) + value !== order.total) throw new RequestError("Проверьте остаток платежа.", 409);
      db.prepare("INSERT INTO checkout_cancellations(order_id,operation_id,actor) VALUES(?,?,?)").run(orderId, operationId, cancelActor);
    }
    db.prepare(`INSERT INTO checkout_refunds(operation_id,order_id,amount,status,created_at) VALUES(?,?,?,'pending',?)`)
      .run(operationId, orderId, value, now);
    return { order_id: orderId, operation_id: operationId, amount: value, status: "pending", created_at: now, provider_id: null };
  });
  if (refund.provider_id && refund.status !== "pending") return { id: refund.provider_id, status: refund.status };
  let result = { id: operationId, status: "succeeded" };
  if (!payment.demo) {
    if (!refund.provider_id) retryable(refund.created_at);
    const body = JSON.stringify({ payment_id: payment.providerId, amount: { value: value.toFixed(2), currency: "RUB" } });
    const data = refundData.safeParse(refund.provider_id
      ? await yookassa("/refunds/" + refund.provider_id)
      : await yookassa("/refunds", body, createHash("sha256").update("refund/" + operationId).digest("hex"))).data;
    if (!data || (refund.provider_id && data.id !== refund.provider_id) || data.payment_id !== payment.providerId ||
      data.amount.value !== value.toFixed(2)) throw new RequestError("Не удалось сверить возврат в ЮKassa.", 409);
    result = { id: data.id, status: data.status };
  }
  return transaction(db => {
    const saved = db.prepare(`UPDATE checkout_refunds SET provider_id=?,status=?
      WHERE operation_id=? AND status='pending' RETURNING provider_id AS id,status`).get(result.id, result.status, operationId);
    const cancellation = db.prepare("SELECT actor FROM checkout_cancellations WHERE operation_id=?").get(operationId);
    // Keep stock reserved while the provider has only acknowledged a refund.
    // The webhook, cron and an operator retry all settle the same intent.
    if (saved && saved.status !== "pending" && cancellation) {
      if (saved.status === "succeeded") updateFulfillment(db, orderId, "cancelled", { actor: String(cancellation.actor) });
      db.prepare("DELETE FROM checkout_cancellations WHERE operation_id=?").run(operationId);
    }
    return (saved ?? db.prepare("SELECT provider_id AS id,status FROM checkout_refunds WHERE operation_id=?")
      .get(operationId)) as { status: string; id: string };
  });
}

