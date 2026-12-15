import type { CustomerOrder, OrderEvent } from "@/lib/contracts";

type Stage = CustomerOrder["fulfillment"]["stage"];

export const customerOrderStatusLabels: Record<Stage, string> = {
  awaiting_payment: "Ожидает оплаты",
  confirmed: "Подтверждён",
  in_production: "В производстве",
  shipped: "В доставке",
  delivered: "Доставлен",
  cancelled: "Отменён",
};

export const customerOrderSteps = [
  { stage: "confirmed", label: "Подтверждение" },
  { stage: "in_production", label: "Производство" },
  { stage: "shipped", label: "Доставка" },
  { stage: "delivered", label: "Получение" },
] as const;

export function isCurrentCustomerOrder(order: CustomerOrder) {
  return order.fulfillment.stage !== "delivered" && order.fulfillment.stage !== "cancelled";
}

export function customerOrderShortNumber(id: string) {
  return id.split("-", 1)[0].toUpperCase();
}

const customerDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow",
});

export function formatCustomerDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Дата уточняется" : customerDate.format(date).replace(/\s+г\.$/u, "");
}

// Keep the wording and the promised Moscow date the same in mail and the
// account. A later plan change must never rewrite an older notification.
export function customerOrderEvent(event: OrderEvent) {
  const date = event.planned && formatCustomerDate(event.planned);
  const was = event.previous && formatCustomerDate(event.previous);
  const plan = date ? "Плановая отправка " + date : "";
  const track = event.tracking ? "Трек СДЭК " + event.tracking : "";
  switch (event.kind) {
    case "plan": return { title: "Уточнили дату отправки", detail: plan };
    case "delay": return { title: "Перенесли отправку", detail: "Новая дата " + date + (was ? " вместо " + was : "") };
    case "overdue": return { title: "Отправка задерживается", detail: "Планировали отправить " + date + ". Сообщим новую дату." };
    case "packed": return { title: "Заказ упакован", detail: plan };
    case "carrier": return { title: event.carrier ?? "Появился трек отправления", detail: track };
    case "stage": {
      if (event.stage === "confirmed") return { title: "Заказ подтверждён", detail: plan };
      if (event.stage === "shipped") return { title: "Заказ передан в СДЭК", detail: [event.carrier, track].filter(Boolean).join(" · ") };
      return { title: customerOrderStatusLabels[event.stage], detail: event.stage === "in_production" ? plan : "" };
    }
  }
}

export function recentCustomerUpdates(orders: readonly CustomerOrder[]) {
  return orders.flatMap(order => {
    const events = order.fulfillment.events;
    if (events?.length) return events.map(event => ({
      orderId: order.id, id: event.id, time: event.at, ...customerOrderEvent(event),
    }));
    return [{
      orderId: order.id, id: 0, time: order.fulfillment.updatedAt ?? order.paidAt ?? order.createdAt,
      title: customerOrderStatusLabels[order.fulfillment.stage], detail: "",
    }];
  }).sort((a,b) => b.time.localeCompare(a.time) || b.id - a.id).slice(0, 20);
}
