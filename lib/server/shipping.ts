import { z } from "zod";
import type { CustomerOrder } from "@/lib/contracts";
import { cdekJson, cdekRequest } from "./cdek";
import { checkoutOrder } from "./checkout-payment";
import { checkoutMode, checkoutSetting, checkoutStore } from "./checkout-store";
import { transaction } from "./db";
import { RequestError } from "./errors";
import { updateFulfillment } from "./fulfillment";

export type Shipment = {
  orderId: string; status: "creating" | "registered" | "shipped" | "delivered" | "attention" | "cancelled";
  trackingNumber?: string; trackingUrl?: string; detail?: string; providerId?: string; updatedAt: string; demo: boolean;
};

const reference = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const created = z.object({ entity: z.object({ uuid: reference }) });
const data = z.object({ entity: z.object({
  uuid: reference, number: z.string(), cdek_number: reference.nullish(),
  statuses: z.array(z.object({ code: z.string(), date_time: z.string() })).optional(),
}) });
const handedOver = new Set([
  "RECEIVED_AT_SHIPMENT_WAREHOUSE", "READY_FOR_SHIPMENT_IN_SENDER_CITY", "TAKEN_BY_TRANSPORTER_FROM_SENDER_CITY",
  "SENT_TO_TRANSIT_CITY", "ACCEPTED_IN_TRANSIT_CITY", "ACCEPTED_AT_TRANSIT_WAREHOUSE", "SENT_TO_SENDER_CITY",
  "SENT_TO_RECIPIENT_CITY", "ACCEPTED_IN_RECIPIENT_CITY", "ACCEPTED_AT_RECIPIENT_CITY_WAREHOUSE",
  "ACCEPTED_AT_PICK_UP_POINT", "TAKEN_BY_COURIER", "READY_FOR_SHIPMENT_IN_TRANSIT_CITY",
  "TAKEN_BY_TRANSPORTER_FROM_TRANSIT_CITY", "ACCEPTED_IN_SENDER_CITY",
]);

function clientNumber(orderId: string) {
  return "DZ-" + orderId.replaceAll("-", "");
}

function payload(order: CustomerOrder) {
  const checkout = order.checkout;
  const items = order.items.flatMap(item => Array.from({ length: item.quantity }, () => item));
  if (!checkout?.city || !checkout.tariff || !checkout.senderCityCode || checkout.packages?.length !== items.length ||
    (checkout.delivery.method === "pickup" && !checkout.delivery.pointCode)) {
    throw new RequestError("Данные доставки не полны. Проверьте заказ.", 409);
  }
  const digits = checkout.recipient.phone.replace(/\D/g, "");
  const phone = digits.length === 10 ? "7" + digits : digits.replace(/^8(?=\d{10}$)/, "7");
  const number = clientNumber(order.id);
  return {
    type: 1, number, tariff_code: checkout.tariff, items_cost_currency: "RUB", recipient_currency: "RUB",
    sender: { name: checkoutSetting("CDEK_SENDER_NAME") },
    recipient: { name: checkout.recipient.name, phones: [{ number: "+" + phone }] },
    ...(process.env.DROPZONE_CDEK_SHIPMENT_POINT
      ? { shipment_point: checkoutSetting("CDEK_SHIPMENT_POINT") }
      : { from_location: { code: checkout.senderCityCode } }),
    ...(checkout.delivery.method === "pickup"
      ? { delivery_point: checkout.delivery.pointCode }
      : { to_location: { code: checkout.city.code, address: checkout.deliveryAddress } }),
    packages: checkout.packages.map((parcel, index) => {
      const item = items[index];
      return {
        ...parcel, number: number + "-" + (index + 1),
        items: [{ name: item.name, ware_key: item.id, payment: { value: 0 }, cost: item.price, amount: 1, weight: parcel.weight }],
      };
    }),
  };
}

function checkOrder(orderId: string) {
  const { order } = checkoutOrder(orderId);
  if (order.checkout?.mode !== checkoutMode()) throw new RequestError("Этот заказ создан в другом режиме доставки.", 409);
  if (order.status !== "paid" || order.fulfillment.stage === "cancelled") throw new RequestError("Заказ не готов к отправке.", 409);
  return order;
}

export function shipmentInfo(orderId: string): Shipment | null {
  const row = checkoutStore().prepare(`SELECT s.*, json_extract(o.checkout,'$.mode') AS mode
    FROM checkout_shipments s JOIN orders o ON o.id=s.order_id WHERE s.order_id=?`).get(orderId);
  if (!row) return null;
  const trackingNumber = row.tracking_number ? String(row.tracking_number) : undefined;
  const demo = row.mode === "demo";
  return {
    orderId, status: row.status as Shipment["status"], trackingNumber, demo,
    ...(trackingNumber && !demo && { trackingUrl: "https://www.cdek.ru/ru/tracking?order_id=" + encodeURIComponent(trackingNumber) }),
    updatedAt: new Date(Number(row.updated_at)).toISOString(), detail: row.detail ? String(row.detail) : undefined,
    providerId: row.provider_id ? String(row.provider_id) : undefined,
  };
}

function fail(orderId: string) {
  checkoutStore().prepare(`UPDATE checkout_shipments SET status=CASE WHEN status='creating' THEN 'attention' ELSE status END,
    detail=?,updated_at=? WHERE order_id=? AND status NOT IN ('delivered','cancelled')`)
    .run("Нет подтверждения от СДЭК. Повторите сверку по номеру " + clientNumber(orderId) + ".", Date.now(), orderId);
}

export async function createShipment(orderId: string): Promise<Shipment> {
  const order = checkOrder(orderId);
  const demo = checkoutMode() === "demo";
  const request = demo ? undefined : payload(order);
  // Claim the only shipment slot *before* POST. If delivery of the response is
  // uncertain, subsequent attempts only look up this number at the carrier.
  const claim = checkoutStore().prepare(`INSERT OR IGNORE INTO checkout_shipments(order_id,status,updated_at,tracking_number,detail)
    VALUES(?,?,?,?,?)`).run(orderId, demo ? "registered" : "creating", Date.now(), demo ? "DEMO-" + orderId.slice(0, 8) : null,
    demo ? "Тестовое отправление. В СДЭК не передано." : null);
  if (demo) return shipmentInfo(orderId)!;
  if (!claim.changes) return syncShipment(orderId);
  try {
    const response = created.safeParse(await cdekJson("/orders", request)).data;
    if (!response) throw new RequestError("СДЭК не подтвердил регистрацию отправления.", 502);
    checkoutStore().prepare("UPDATE checkout_shipments SET provider_id=?,updated_at=? WHERE order_id=? AND provider_id IS NULL")
      .run(response.entity.uuid, Date.now(), orderId);
  } catch (error) {
    fail(orderId);
    throw error;
  }
  // The carrier registers orders asynchronously. The initial UUID is enough
  // to reconcile later even if the tracking number is not yet available.
  return syncShipment(orderId);
}

function classify(code: string): { status: Shipment["status"]; message: string } {
  if (code === "DELIVERED") return { status: "delivered", message: "Получено" };
  if (code === "REMOVED" || code === "CANCELED" || code === "CANCELLED") return { status: "cancelled", message: "Отправление отменено в СДЭК" };
  if (code === "NOT_DELIVERED") return { status: "attention", message: "СДЭК не смог вручить заказ" };
  if (code.includes("RETURN")) return { status: "attention", message: "Возврат отправителю" };
  if (code === "ACCEPTED_AT_PICK_UP_POINT") return { status: "shipped", message: "Ожидает в пункте выдачи" };
  if (code === "TAKEN_BY_COURIER") return { status: "shipped", message: "Передано курьеру" };
  if (handedOver.has(code)) return { status: "shipped", message: "В пути" };
  return { status: "registered", message: "Оформлено в СДЭК, ожидает передачи" };
}

export async function syncShipment(orderId: string): Promise<Shipment> {
  const shipment = shipmentInfo(orderId);
  if (!shipment) throw new RequestError("Отправление ещё не создано.", 404);
  checkOrder(orderId);
  if (shipment.demo || shipment.status === "cancelled") return shipment;
  try {
    const number = clientNumber(orderId);
    const path = shipment.providerId ? "/orders/" + shipment.providerId : "/orders?im_number=" + number;
    const entity = data.safeParse(await cdekJson(path)).data?.entity;
    if (!entity || entity.number !== number || (shipment.providerId && shipment.providerId !== entity.uuid)) {
      throw new RequestError("Не удалось сверить номер отправления в СДЭК.", 409);
    }
    const latest = (entity.statuses ?? []).map(status => ({ ...status, time: Date.parse(status.date_time) }))
      .filter(status => Number.isFinite(status.time)).sort((a, b) => b.time - a.time)[0];
    const { status, message } = classify(latest?.code ?? "");
    transaction(db => {
      const { fulfillment } = checkOrder(orderId);
      const old = shipmentInfo(orderId)!;
      const tracking = entity.cdek_number || old.trackingNumber;
      if ((old.providerId && old.providerId !== entity.uuid) || (old.trackingNumber && tracking !== old.trackingNumber)) {
        throw new RequestError("СДЭК изменил идентификатор отправления. Нужна ручная сверка.", 409);
      }
      if (old.status === "delivered" || old.status === "cancelled" || old.status === "shipped" && status === "registered") return;
      const change = db.prepare(`UPDATE checkout_shipments SET status=?,provider_id=?,tracking_number=?,detail=?,updated_at=?,carrier_at=?
        WHERE order_id=? AND (carrier_at IS NULL OR carrier_at<=?)`)
        .run(status, entity.uuid, tracking ?? null, message, Date.now(), latest?.time ?? null, orderId, latest?.time ?? null);
      if (!change.changes) return;
      db.prepare("INSERT OR REPLACE INTO checkout_carrier_status(order_id,message) VALUES(?,?)").run(orderId, message);
      const stage = status === "shipped" || status === "delivered" ? status : fulfillment.stage;
      if (stage !== "awaiting_payment" && stage !== "cancelled") updateFulfillment(db, orderId, stage, {
        trackingNumber: tracking, trackingUrl: shipmentInfo(orderId)?.trackingUrl, actor: "СДЭК", carrierStatus: message,
      });
    });
    return shipmentInfo(orderId)!;
  } catch (error) {
    fail(orderId);
    throw error;
  }
}

export async function downloadWaybill(orderId: string): Promise<Uint8Array> {
  const shipment = shipmentInfo(orderId);
  checkOrder(orderId);
  if (!shipment?.providerId || shipment.demo || shipment.status === "cancelled") {
    throw new RequestError("Для накладной нужна регистрация отправления в СДЭК.", 409);
  }
  const db = checkoutStore();
  let print = db.prepare("SELECT print_id FROM checkout_shipments WHERE order_id=?").get(orderId)!.print_id;
  if (!print) {
    const result = created.safeParse(await cdekJson("/print/orders", { orders: [{ order_uuid: shipment.providerId }], copy_count: 1 })).data;
    if (!result) throw new RequestError("СДЭК не подтвердил подготовку накладной.", 502);
    print = result.entity.uuid;
    db.prepare("UPDATE checkout_shipments SET print_id=? WHERE order_id=?").run(print, orderId);
  }
  const pdf = await cdekRequest("/print/orders/" + print + ".pdf", undefined, true);
  if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new RequestError("Накладная ещё не готова. Повторите запрос позже.", 409);
  return new Uint8Array(pdf);
}

