import { expect, test, type Page } from "@playwright/test";
import type { CustomerOrder } from "@/lib/contracts";

test.use({
  baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
  hasTouch: true,
});

const order: CustomerOrder = {
  id: "ac123456-1111-4111-8111-111111111111", status: "paid", total: 11660,
  createdAt: "2026-12-11T09:00:00Z", paidAt: "2026-12-11T09:01:00Z",
  checkout: {
    delivery: { method: "pickup" }, deliveryPrice: 460, deliveryAddress: "Москва, ул. Беговая, 38/1",
    recipient: { name: "Анна Сергеевна Иванова", phone: "+79990000001" },
    payment: "card", mode: "sandbox", offerAccepted: true, privacyAccepted: true,
  },
  fulfillment: {
    stage: "shipped", updatedAt: "2026-12-14T11:40:00Z", trackingNumber: "001234567890",
    trackingUrl: "https://www.cdek.ru/ru/tracking?order_id=001234567890", carrierStatus: "В пути",
  },
  items: [{
    id: "1", name: "Образец · Прямое худи на молнии", color: "black", image: "/gb-constructor/models/straight-front.jpeg",
    price: 3900, quantity: 2, inscription: "", selection: {
      kind: "product", slug: "straight", sample: true, size: "M",
      fit: { garmentLengthCm: 70, lengthCm: 176, widthCm: 58, sleeveMode: "height" },
    },
  }, {
    id: "2", name: "Худи оверсайз", color: "graphite", image: "/storefront/product/atelier-source.png",
    price: 3400, quantity: 1, inscription: "Свобода", selection: { kind: "product", slug: "atelier-collaba", size: "XL" },
  }],
};

async function open(page: Page, data: CustomerOrder, last4: string | null = null) {
  const calls: string[] = [];
  await page.route("**/api/customer", route => route.fulfill({ json: { customer: { email: "customer@example.test" } } }));
  await page.route("**/api/customer/notifications", route => route.fulfill({ json: { notifications: [], unreadCount: 0 } }));
  await page.route("**/api/customer/orders/" + data.id, route => route.fulfill({ json: { order: data } }));
  await page.route("**/api/customer/orders/" + data.id + "/card", route => {
    calls.push(route.request().method());
    return route.fulfill({ json: { last4 } });
  });
  await page.goto("/account/orders/" + data.id);
  await expect(page.getByRole("heading", { name: "№ AC123456" })).toBeVisible();
  return calls;
}

test("Карточка заказа показывает этап один раз, трек копируется, мерки раскрываются по запросу", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async (value: string) => { document.body.dataset.copied = value; } },
  }));
  await open(page, order, "1234");
  const help = page.getByRole("link", { name: "Поддержка по заказу" });
  await expect(help).toHaveAttribute("href", "/account/support?order=" + order.id);
  expect((await help.boundingBox())!.width).toBeGreaterThan(300);
  await expect(page.getByText("Карта *1234")).toBeVisible();
  await expect(page.getByText(/Полный номер|В доставке|Дата оплаты|Сумма заказа/)).toHaveCount(0);
  await expect(page.getByText(order.id)).toHaveCount(0);
  await expect(page.locator('[aria-current="step"]')).toHaveText("Доставка");
  await expect(page.locator("main h2")).toHaveText(["№ AC123456", "Доставка", "Состав заказа"]);
  await expect(page.getByText(order.items[0].name)).toHaveCount(1);
  await expect(page.getByText("Ширина")).toBeHidden();
  await expect(page.getByText("7 800 ₽")).toBeVisible();
  await expect(page.getByText("11 660 ₽")).toBeVisible();
  await expect(page.getByRole("link", { name: "001234567890" })).toHaveAttribute("href", order.fulfillment.trackingUrl!);
  await page.screenshot({ path: info.outputPath("order-top.png") });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.screenshot({ path: info.outputPath("order-items.png") });
  await page.getByRole("button", { name: "Скопировать трек-номер" }).tap();
  await expect(page.locator("body")).toHaveAttribute("data-copied", "001234567890");
  await expect(page.getByText("Трек-номер скопирован")).toBeAttached();
  await page.getByText("Параметры пошива").tap();
  await expect(page.getByText("58 см")).toBeVisible();
  for (const width of [320, 390, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath("order-" + width + ".png"), fullPage: true });
  }
});

test("СБП без запроса карты, заказ без трека и без доступной оплаты", async ({ page }) => {
  const calls = await open(page, { ...order, checkout: { ...order.checkout!, payment: "sbp" },
    fulfillment: { stage: "cancelled", refunded: 11660 } });
  await expect(page.getByText("СБП")).toBeVisible();
  await expect(page.getByText("Отменён")).toBeVisible();
  await expect(page.getByText("Возвращено")).toBeVisible();
  await expect(page.getByRole("button", { name: "Скопировать трек-номер" })).toHaveCount(0);
  await expect(page.getByText("Перейти к оплате")).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("Без цифр карты виден способ оплаты, при запрете копирования остаётся номер", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  const calls = await open(page, { ...order, fulfillment: { ...order.fulfillment, trackingUrl: undefined } });
  await expect.poll(() => calls).toEqual(["GET"]);
  await expect(page.getByText("Банковская карта")).toBeVisible();
  await page.getByRole("button", { name: "Скопировать трек-номер" }).click();
  await expect(page.getByText(/Не удалось скопировать/)).toBeVisible();
  await expect(page.getByText("001234567890")).toBeVisible();
});

test("Неоплаченный заказ сохраняет переход к оплате и не запрашивает карту", async ({ page }) => {
  const calls = await open(page, { ...order, status: "pending", paidAt: undefined, fulfillment: { stage: "awaiting_payment" } });
  await expect(page.getByText("Не оплачено")).toBeVisible();
  await expect(page.getByText("Перейти к оплате")).toHaveAttribute("href", "/checkout/" + order.id);
  expect(calls).toEqual([]);
});

test("Без входа нельзя запросить последние цифры карты", async ({ request }) => {
  const response = await request.get("/api/customer/orders/" + order.id + "/card");
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toContain("no-store");
});
