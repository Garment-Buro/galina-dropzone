export const pickupPoint = { name: "СДЭК", address: "Москва, ул. Беговая, 38/1" } as const;
export const courierPrice = 390;

export const checkoutPolicies = {
  offer: {
    title: "Публичная оферта",
    text: "Перед оплатой проверьте размер, параметры изделия и данные доставки. Цена товара и стоимость доставки указаны в заказе. Статус изготовления и отправления появится в личном кабинете. По вопросам изменений, отмены и возврата свяжитесь с поддержкой из карточки заказа.",
  },
  privacy: {
    title: "Политика конфиденциальности",
    text: "Для оформления заказа мы используем почту, имя, телефон и данные доставки. Данные получателя передаются службе доставки. В кабинете мы сохраняем заказ и способ оплаты, дополняем недостающие контактные данные и запоминаем адрес или пункт выдачи. Данные банковской карты в ателье не хранятся.",
  },
} as const;
export const paymentMethodIds = ["card", "sbp"] as const;
export type PaymentMethod = (typeof paymentMethodIds)[number];
export const paymentMethods: Record<PaymentMethod, string> = { card: "Банковская карта", sbp: "СБП" };
export type DeliveryMethod = "pickup" | "courier";
export type CheckoutMode = "demo" | "sandbox" | "live";
export type City = { code: number; city: string; region?: string };
export type PickupPoint = { code: string; cityCode: number; address: string; lat: number; lng: number; hours?: string; maxWeightKg?: number };
export type Parcel = { weight: number; length: number; height: number; width: number };
export type DeliveryTarget = { method: "pickup"; cityCode?: number; pointCode?: string }
  | { method: "courier"; cityCode?: number; address: string };
export type DeliveryQuote = {
  id: string;
  price: number;
  expiresAt: number;
  address: string;
  periodMin?: number;
  periodMax?: number;
  productionDays: number;
  subtotal: number;
  mode: CheckoutMode;
};

export type CheckoutInput = {
  delivery: DeliveryTarget;
  quoteId?: string;
  recipient: { name: string; phone: string; noPatronymic?: boolean };
  anotherRecipient?: boolean;
  remember?: boolean;
  payment: PaymentMethod;
  offerAccepted: true;
  privacyAccepted: true;
};

export type CheckoutDetails = CheckoutInput & {
  deliveryPrice: number;
  deliveryAddress: string;
  // Old receipts predate delivery snapshots. New checkouts freeze the data used
  // by the carrier even if the shop's tariff or packaging settings change.
  city?: City;
  mode?: CheckoutMode;
  packages?: Parcel[];
  tariff?: number;
  senderCityCode?: number;
  periodMin?: number;
  periodMax?: number;
  productionDays?: number;
};

export function isRecipientName(name: string, noPatronymic = false) {
  const parts = name.trim().split(/\s+/);
  return parts.length >= (noPatronymic ? 2 : 3) && parts.every(part =>
    /^\p{L}[\p{L}\p{M}]*(?:[-’'‑][\p{L}\p{M}]+)*$/u.test(part));
}

export function formatCheckoutPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  const international = value.trimStart().startsWith("+");
  if (!digits) return international ? "+" : "";
  const domestic = international ? digits.startsWith("7") : /^[78]/.test(digits) || digits.length <= 10;
  const groups = domestic ? [1,3,3,2,2] : digits.startsWith("375") ? [3,2,3,2,2] : [1,3,3,3];
  let rest = domestic ? "7" + digits.replace(/^[78]/, "") : digits;
  const chunks: string[] = [];
  for (const width of groups) {
    if (!rest) break;
    chunks.push(rest.slice(0,width));
    rest = rest.slice(width);
  }
  if (rest) chunks.push(rest);
  return "+" + chunks.join(" ");
}

export function isCheckoutPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  if (!/^\+?[\d ().-]+$/.test(value)) return false;
  if (value.startsWith("+7")) return digits.length === 11;
  if (value.startsWith("+375")) return digits.length === 12;
  return digits.length >= 10 && digits.length <= 15;
}

export function formatDeliveryTime(quote: Pick<DeliveryQuote, "periodMin" | "periodMax">) {
  const { periodMin, periodMax } = quote;
  if (periodMin == null && periodMax == null) return "Срок уточняется";
  if (periodMin == null) return "до " + periodMax + " дн.";
  if (periodMax == null) return "от " + periodMin + " дн.";
  return (periodMin === periodMax ? periodMin : periodMin + "–" + periodMax) + " дн.";
}

