import type { CustomerOrder } from "@/lib/contracts";
import { RequestError } from "./errors";

export const rubles = (value: number) => ({ value: value.toFixed(2), currency: "RUB" });

export function paymentReceipt(order: CustomerOrder, email: string) {
  function item(description: string, price: number, quantity: number, subject: "commodity" | "service") {
    return {
      description: Array.from(description).slice(0, 128).join(""), quantity: quantity.toFixed(2),
      amount: rubles(price), vat_code: 1, payment_mode: "full_payment", payment_subject: subject,
    };
  }
  const items = order.items.map(line => item(line.name, line.price, line.quantity, "commodity"));
  if (order.checkout?.deliveryPrice) items.push(item("Доставка СДЭК", order.checkout.deliveryPrice, 1, "service"));
  if (items.some(row => Number(row.amount.value) <= 0) ||
    items.reduce((sum, row) => sum + Number(row.amount.value) * Number(row.quantity), 0) !== order.total)
    throw new RequestError("Проверьте состав и сумму заказа.", 409);
  return { customer: { email }, items };
}

// The operations UI refunds whole rubles. Allocate sequentially against the
// immutable receipt, including the remaining part of an already refunded unit.
export function partialReceipt(receipt: ReturnType<typeof paymentReceipt>, offset: number, value: number) {
  const items = [];
  for (const line of receipt.items) {
    const price = Number(line.amount.value);
    for (let i = 0; i < Number(line.quantity) && value; i++) {
      if (offset >= price) { offset -= price; continue; }
      const part = Math.min(value, price - offset);
      items.push({ ...line, quantity: "1.00", amount: rubles(part) });
      value -= part;
      offset = 0;
    }
  }
  if (value) throw new RequestError("Не удалось собрать чек возврата.", 409);
  return { customer: receipt.customer, items };
}
