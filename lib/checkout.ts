export const pickupPoint = { name: "СДЭК", address: "Москва, ул. Беговая, 38/1" } as const;
export const courierPrice = 390;

export const checkoutPolicies = {
  offer: {
    title: "Публичная оферта",
    text: "Перед оплатой проверьте размер, параметры изделия и данные доставки. Цена товара и стоимость доставки указаны в заказе. Статус изготовления и отправления появится в личном кабинете. По вопросам изменений, отмены и возврата свяжитесь с поддержкой из карточки заказа.",
  },
  privacy: {
    title: "Политика конфиденциальности",
    text: "Для оформления заказа мы используем почту, имя, телефон и данные доставки. Данные получателя передаются службе доставки. Заказ сохраняется в вашем кабинете. При включённом сохранении мы дополним недостающие данные профиля, адрес и предпочтительный способ оплаты. Данные банковской карты в ателье не хранятся.",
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
  recipient: { name: string; phone: string };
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

export function isCheckoutPhone(value: string) {
  return /^[+\d().\s-]+$/.test(value) && /^\d{10,15}$/.test(value.replace(/\D/g, ""));
}

export function formatDeliveryTime(quote: Pick<DeliveryQuote, "periodMin" | "periodMax">) {
  const { periodMin, periodMax } = quote;
  if (periodMin == null && periodMax == null) return "Срок уточняется";
  if (periodMin == null) return "до " + periodMax + " дн.";
  if (periodMax == null) return "от " + periodMin + " дн.";
  return (periodMin === periodMax ? periodMin : periodMin + "–" + periodMax) + " дн.";
}

