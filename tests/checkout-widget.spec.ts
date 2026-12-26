import { expect, test, type Page } from "@playwright/test";

const baseURL = process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000";
const id = "a87543fe-63ec-49b0-85be-d0b4945fe104";
const path = "/checkout/" + id;
const script = "https://yookassa.ru/checkout-widget/v1/checkout-widget.js";
const token = "fake-widget-confirmation";

test.use({ baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
test.skip(!["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname), "Только локальный сервер");

const sdk = `
  window.YooMoneyCheckoutWidget = class {
    constructor(options) { this.options = options; }
    async render(id) {
      if (this.options.confirmation_token !== "${token}") return this.options.error_callback();
      this.container = document.getElementById(id);
      const button = document.createElement('button');
      button.textContent = 'Карта •• 1234';
      button.onclick = () => location.assign(this.options.return_url);
      this.container.append(button);
    }
    destroy() {
      this.container?.replaceChildren();
      document.body.dataset.widgetDestroyed = "yes";
    }
  };
`;

async function mockCheckout(page: Page, method = "card") {
  const state = {
    starts: 0, checks: 0, widgets: 0, status: "pending",
    authorized: true, cancelled: false, failLoad: false, held: false, failCheck: false,
  };
  await page.route(script, route => {
    state.widgets++;
    return state.failLoad ? route.abort() : route.fulfill({ contentType: "application/javascript", body: sdk });
  });
  await page.route("**/api/**", route => {
    const url = new URL(route.request().url());
    const denied = () => route.fulfill({ status: 404, json: { error: "Заказ не найден." } });
    if (url.pathname === "/api/customer/orders/" + id) {
      if (!state.authorized) return denied();
      const order = {
        id, status: "pending", items: [], total: 9900, createdAt: new Date().toISOString(),
        fulfillment: { stage: state.cancelled ? "cancelled" : "awaiting_payment", paymentHeld: state.held },
        checkout: {
          delivery: { method: "courier" }, deliveryPrice: 300, deliveryAddress: "Москва",
          recipient: { name: "Тест", phone: "" }, payment: method, mode: "live",
        },
      };
      return route.fulfill({ json: { order } });
    }
    if (url.pathname.startsWith("/api/payments/")) {
      expect(route.request().method()).toBe("POST");
      expect(route.request().postDataJSON()).toEqual({ id });
      const payment = { orderId: id, refunded: 0, status: state.status, providerId: state.starts ? "payment-test" : undefined };
      if (url.pathname === "/api/payments/start") {
        state.starts++;
        if (method === "sbp") return route.fulfill({ json: { payment, redirect: "https://example.test/sbp" } });
        return route.fulfill({ json: { payment, confirmationToken: token } });
      }
      expect(url.pathname).toBe("/api/payments/refresh");
      state.checks++;
      if (state.failCheck) return route.fulfill({ status: 503, json: { error: "Проверка временно недоступна." } });
      return route.fulfill({ json: { payment } });
    }
    return denied();
  });
  return state;
}

test("Виджет ждёт явного действия, возврат дожидается подтверждения холда", async ({ page }) => {
  const state = await mockCheckout(page);
  await page.goto(path);
  const pay = page.getByRole("button", { name: "Перейти к оплате" });
  await expect(pay).toBeEnabled();
  expect(state.starts).toBe(0);
  expect(state.widgets).toBe(0);
  await pay.click();
  const card = page.getByRole("button", { name: "Карта •• 1234" });
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage, document.cookie]))).not.toContain(token);
  await card.click();
  await expect(page).toHaveURL(path + "?payment=return");
  await expect(page.getByText("Проверяем платёж в ЮKassa…")).toBeVisible();
  state.status = "held";
  await expect(page.getByRole("heading", { name: "Сумма зарезервирована" })).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: /к оплате|Продолжить оплату/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Заказ оплачен" })).toHaveCount(0);
  expect(state.starts).toBe(1);
  expect(state.widgets).toBe(1);
});

test("Смена аккаунта убирает виджет и данные заказа", async ({ page }) => {
  const state = await mockCheckout(page);
  await page.goto(path);
  await page.getByRole("button", { name: "Перейти к оплате" }).click();
  await expect(page.getByRole("button", { name: "Карта •• 1234" })).toBeVisible();
  state.authorized = false;
  await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", { key: "dropzone:session-changed" })));
  await expect(page.locator("body")).toHaveAttribute("data-widget-destroyed", "yes");
  await expect(page.getByText("Заказ не найден.")).toBeVisible();
  await expect(page.getByText("Карта •• 1234")).toHaveCount(0);
  await expect(page.getByText(id)).toHaveCount(0);
  expect(state.starts).toBe(1);
});

test("После ошибки SDK разрешён ручной повтор, проверка уничтожает виджет", async ({ page }) => {
  const state = await mockCheckout(page);
  state.failLoad = true;
  await page.goto(path);
  await page.getByRole("button", { name: "Перейти к оплате" }).click();
  await expect(page.getByText(/Не удалось открыть форму/)).toBeVisible();
  state.failLoad = false;
  await page.getByRole("button", { name: /к оплате|Продолжить оплату/ }).click();
  await expect(page.getByRole("button", { name: "Карта •• 1234" })).toBeVisible();
  state.status = "capturing";
  await page.getByRole("button", { name: "Проверить статус платежа" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-widget-destroyed", "yes");
  await expect(page.getByText(/Ждём подтверждения списания/)).toBeVisible();
  state.status = "paid";
  await expect(page.getByRole("heading", { name: "Заказ оплачен" })).toBeVisible({ timeout: 10000 });
  expect(state.starts).toBe(2);
});

test("При недоступной проверке сохраняем холд из заказа без предложения оплатить", async ({ page }) => {
  const state = await mockCheckout(page);
  state.held = state.failCheck = true;
  await page.goto(path);
  await expect(page.getByText("Проверка временно недоступна.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Сумма зарезервирована" })).toBeVisible();
  await expect(page.getByRole("button", { name: /к оплате|Продолжить оплату/ })).toHaveCount(0);
  expect(state.starts).toBe(0);
});

test("Пока банк снимает блокировку, повторная оплата недоступна", async ({ page }) => {
  const state = await mockCheckout(page);
  state.status = "releasing";
  await page.goto(path);
  await expect(page.getByText(/ЮKassa снимает блокировку/)).toBeVisible();
  await expect(page.getByRole("button", { name: /к оплате|Продолжить оплату/ })).toHaveCount(0);
  state.cancelled = true;
  state.status = "cancelled";
  await page.getByRole("button", { name: "Проверить статус платежа" }).click();
  await expect(page.getByRole("heading", { name: "Заказ отменён" })).toBeVisible();
  await expect(page.getByRole("button", { name: /к оплате|Продолжить оплату/ })).toHaveCount(0);
  expect(state.starts).toBe(0);
});

test("Ошибка проверки при возврате не запускает платёж и допускает ручную проверку", async ({ page }) => {
  const state = await mockCheckout(page);
  state.failCheck = true;
  await page.goto(path + "?payment=return");
  await expect(page.getByText("Проверка временно недоступна.")).toBeVisible();
  await expect(page.getByRole("button", { name: /к оплате|Продолжить оплату/ })).toHaveCount(0);
  state.failCheck = false;
  state.status = "held";
  await page.getByRole("button", { name: "Проверить статус платежа" }).click();
  await expect(page.getByRole("heading", { name: "Сумма зарезервирована" })).toBeVisible();
  expect(state.starts).toBe(0);
});

test("СБП списывается сразу и возвращает покупателя в оплаченный заказ без виджета карт", async ({ page }) => {
  const state = await mockCheckout(page, "sbp");
  await page.route("https://example.test/sbp", route => route.fulfill({ body: "СБП" }));
  await page.goto(path);
  await expect(page.getByText(/деньги спишутся сразу/)).toBeVisible();
  await page.getByRole("button", { name: "Перейти к оплате" }).click();
  await expect(page).toHaveURL("https://example.test/sbp");
  state.status = "paid";
  await page.goto(path + "?payment=return");
  await expect(page.getByRole("heading", { name: "Заказ оплачен" })).toBeVisible();
  expect(state.starts).toBe(1);
  expect(state.widgets).toBe(0);
});
