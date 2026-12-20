import type { NextRequest } from "next/server";
import { z } from "zod";
import { acceptLatePayment, checkoutOrder, paymentInfo, refreshPayment, refundPayment } from "../checkout-payment";
import { checkoutMode, checkoutStore } from "../checkout-store";
import { payOrder } from "../commerce";
import { transaction } from "../db";
import { assertNoExperimentalK52Fulfillment } from "./projects";
import { RequestError } from "../errors";
import { updateFulfillment } from "../fulfillment";
import { createShipment, downloadWaybill, shipmentInfo, syncShipment } from "../shipping";

const command = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["payment", "accept", "simulate", "shipment", "tracking", "waybill", "shipped", "delivered"]) }),
  z.object({ action: z.literal("plan"), date: z.iso.date() }),
  z.object({ action: z.literal("cancel"), operationId: z.uuid(), amount: z.int().nonnegative() }),
  z.object({ action: z.literal("refund"), operationId: z.uuid(), amount: z.int().positive() }),
  z.object({ action: z.literal("checkRefund"), operationId: z.uuid() }),
]);
type Command = z.infer<typeof command>;
const names: Record<Command["action"], string> = {
  payment: "Сверка платежа", accept: "Принять позднюю оплату", simulate: "Тестовая оплата",
  shipment: "Оформление в СДЭК", tracking: "Сверка отправления", waybill: "Накладная",
  plan: "План отгрузки", cancel: "Отмена заказа", refund: "Возврат", checkRefund: "Сверка возврата",
  shipped: "Тестовая отправка", delivered: "Тестовая выдача",
};

function snapshot(orderId: string) {
  const { order } = checkoutOrder(orderId);
  const db = checkoutStore();
  const packed = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='work_projects'").get() &&
    db.prepare(`SELECT 1 FROM work_projects p WHERE order_id=? AND state='packed' AND NOT EXISTS (
      SELECT 1 FROM work_units w JOIN production_units u ON w.id=u.id JOIN order_items i ON i.id=u.line_id
      WHERE i.order_id=p.order_id AND (w.issue IS NOT NULL OR w.lane<>'done'))`).get(orderId));
  const pending = db.prepare(`SELECT operation_id AS operationId, amount FROM checkout_refunds
    WHERE order_id=? AND status='pending'`).all(orderId) as { operationId: string; amount: number }[];
  const history = db.prepare(`SELECT actor,action,strftime('%Y-%m-%dT%H:%M:%fZ',at) AS at FROM checkout_history
    WHERE order_id=? ORDER BY id DESC LIMIT 50`).all(orderId) as { actor: string; action: string; at: string }[];
  const payment = paymentInfo(orderId);
  const shipment = shipmentInfo(orderId);
  const refundable = payment.status === "paid" || payment.status === "attention" && payment.providerId;
  return {
    active: order.checkout?.mode === checkoutMode(), mode: order.checkout?.mode,
    stage: order.fulfillment.stage, planned: order.fulfillment.plannedShipAt,
    packed, shipment, payment, pending, history,
    remaining: refundable ? order.total - payment.refunded : 0,
    canCancel: !["shipped", "delivered", "cancelled"].includes(order.fulfillment.stage)
      && (!shipment || shipment.demo || shipment.status === "cancelled") && !pending.length
      && !(payment.status === "attention" && !payment.providerId),
  };
}
export type OrderOperations = ReturnType<typeof snapshot>;

async function perform(orderId: string, actor: string, input: Command) {
  if (["plan", "shipment", "tracking", "waybill", "shipped", "delivered"].includes(input.action)) {
    assertNoExperimentalK52Fulfillment(orderId);
  }
  const state = snapshot(orderId);
  const { payment, stage, remaining, pending, shipment, active } = state;
  if (!active) throw new RequestError("Проверьте режим интеграции для этого заказа.", 409);
  const ready = stage !== "cancelled" && payment.status === "paid" && remaining > 0 && !pending.length;
  switch (input.action) {
    case "payment":
      await refreshPayment(orderId);
      return;
    case "simulate":
      if (!payment.demo || stage !== "awaiting_payment") throw new RequestError("Тестовая оплата недоступна.", 409);
      payOrder(orderId, undefined, checkoutOrder(orderId).buyer);
      return;
    case "accept":
      if (stage === "cancelled") throw new RequestError("Заказ уже отменён.", 409);
      if ((await acceptLatePayment(orderId)).status !== "paid") throw new RequestError("Оплата не подтверждена.", 409);
      return;
    case "refund":
      if (payment.status==="paid" && !["shipped","delivered","cancelled"].includes(stage) &&
          input.amount===remaining && !checkoutStore().prepare("SELECT 1 FROM checkout_refunds WHERE operation_id=? AND order_id=?").get(input.operationId,orderId))
        throw new RequestError("До передачи перевозчику верните всю сумму через отмену заказа.",409);
      await refundPayment(orderId, input.operationId, input.amount);
      return;
    case "checkRefund": {
      const row = pending.find(item => item.operationId === input.operationId);
      if (row) await refundPayment(orderId, row.operationId, row.amount);
      return;
    }
    case "cancel":
      if (stage === "cancelled") return;
      if (!state.canCancel || input.amount !== remaining) throw new RequestError("Обновите данные заказа и проверьте отправление.", 409);
      if (remaining > 0) {
        await refundPayment(orderId, input.operationId, remaining, actor);
      } else {
        transaction(db => updateFulfillment(db, orderId, "cancelled", { actor }));
      }
      return;
    case "plan":
      if (!ready || stage === "shipped" || stage === "delivered" || stage === "awaiting_payment") {
        throw new RequestError("План отгрузки недоступен.", 409);
      }
      transaction(db => updateFulfillment(db, orderId, stage, { actor, plannedShipAt: input.date + "T12:00:00Z" }));
      return;
    case "shipment":
      if (!ready || !state.packed || stage === "shipped" || stage === "delivered") {
        throw new RequestError("Проверьте оплату и завершите упаковку на производстве.", 409);
      }
      await createShipment(orderId);
      return;
    case "tracking":
      await syncShipment(orderId);
      return;
    case "waybill":
      return new Response(new Uint8Array(await downloadWaybill(orderId)), { headers: {
        "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="cdek-' + orderId + '.pdf"',
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      } });
    case "shipped":
    case "delivered": {
      if (!ready || !shipment?.demo || (input.action === "delivered" ? stage !== "shipped" : !state.packed)) {
        throw new RequestError("Проверьте этап тестовой доставки.", 409);
      }
      const next = input.action;
      transaction(db => {
        updateFulfillment(db, orderId, next, { actor, trackingNumber: shipment.trackingNumber });
        db.prepare("UPDATE checkout_shipments SET status=?,updated_at=? WHERE order_id=?").run(next, Date.now(), orderId);
      });
      return;
    }
  }
}

// The production route has already verified the administrator's session
// and resolved the numeric CRM order number to the immutable order UUID.
export async function operations(request: NextRequest, orderId: string, staffId: number): Promise<Response> {
  const headers = { "Cache-Control": "private, no-store" };
  if (request.method === "GET") return Response.json(snapshot(orderId), { headers });
  if (request.method !== "POST") throw new RequestError("Метод недоступен.", 405);
  const input = command.safeParse(await request.json().catch(() => null)).data;
  if (!input) throw new RequestError("Проверьте параметры операции.");
  const actor = "Сотрудник №" + staffId;
  const note = names[input.action] + ("amount" in input ? " · " + input.amount + " ₽" : "date" in input ? " · " + input.date : "");
  const audit = (action: string) => checkoutStore().prepare("INSERT INTO checkout_history(order_id,actor,action) VALUES(?,?,?)")
    .run(orderId, actor, action);
  checkoutOrder(orderId);
  audit(note);
  try {
    const file = await perform(orderId, actor, input);
    return file ?? Response.json(snapshot(orderId), { headers });
  } catch (error) {
    audit("Ошибка · " + note);
    throw error;
  }
}

