export const customerProfileTitles = {
  addresses: "Мои адреса",
  payments: "Способы оплаты",
  notifications: "Уведомления",
  support: "Поддержка",
  legal: "Правовая информация",
  about: "О приложении",
} as const;

export type CustomerProfileSection = keyof typeof customerProfileTitles;

export function isCustomerSettingsDrawer(section?: CustomerProfileSection): section is "addresses" | "payments" {
  return section === "addresses" || section === "payments";
}

export type CustomerView =
  | { kind: "profile"; title: string; section?: CustomerProfileSection }
  | { kind: "orders" | "wardrobe"; title: string }
  | { kind: "order"; title: string; id: string };

export function readCustomerView(parts: string[] = []): CustomerView | undefined {
  const [section, id] = parts;
  if (!parts.length) return { kind: "profile", title: "Профиль" };
  if (parts.length === 2 && section === "orders" && /^[a-z\d-]{1,128}$/i.test(id)) {
    return { kind: "order", title: "Заказ", id };
  }
  if (parts.length !== 1) return;
  if (section === "orders") return { kind: "orders", title: "Заказы" };
  if (section === "wardrobe") return { kind: "wardrobe", title: "Мой шкаф" };
  if (Object.hasOwn(customerProfileTitles, section)) {
    const key = section as CustomerProfileSection;
    return { kind: "profile", title: customerProfileTitles[key], section: key };
  }
}
