import type { CustomerOrder } from "@/lib/contracts";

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
