export const pickupPoint = { name: "СДЭК", address: "Москва, ул. Беговая, 38/1" } as const;
export const courierPrice = 390;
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
