export const pickupPoint = { name: "СДЭК", address: "Москва, ул. Беговая, 38/1" } as const;
export const courierPrice = 390;
export const checkoutPolicies = {
  offer: {
    title: "Публичная оферта",
    text: "Заказ в «Ателье Коллаба» демонстрирует покупку с выбранными параметрами изделия и доставки. Оплата подтверждается в тестовом режиме. Деньги не списываются, отправление не создаётся.",
  },
  privacy: {
    title: "Политика конфиденциальности",
    text: "Корзина хранится в браузере. В демозаказе сохраняются имя, телефон получателя, параметры покупки и доставки. Заказы, привязанные к подтверждённому аккаунту, доступны в личном кабинете. В кабинете также сохраняются добавленные адреса, настройки и конфигурации вещей. Для проверки можно указать тестовые данные.",
  },
} as const;
export const paymentMethodIds = ["card", "sbp"] as const;
export type PaymentMethod = (typeof paymentMethodIds)[number];
export const paymentMethods: Record<PaymentMethod, string> = { card: "Банковская карта", sbp: "СБП" };
export type DeliveryMethod = "pickup" | "courier";

export type CheckoutInput = {
  delivery: { method: "pickup" } | { method: "courier"; address: string };
  recipient: { name: string; phone: string };
  payment: PaymentMethod;
  offerAccepted: true;
  privacyAccepted: true;
};

export type CheckoutDetails = CheckoutInput & { deliveryPrice: number; deliveryAddress: string };

export function isCheckoutPhone(value: string) {
  return /^[+\d().\s-]+$/.test(value) && /^\d{10,15}$/.test(value.replace(/\D/g, ""));
}
