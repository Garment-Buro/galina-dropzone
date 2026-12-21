import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { transaction } from "@/lib/server/db";
import { signInVerifiedPartner, partnerSessionCookie } from "@/lib/server/partners";

const baseURL = process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000";
test.use({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
test.beforeEach(async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", route => route.fulfill({
    contentType: "image/svg+xml", body: '<svg width="256" height="256" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#eeeeea"/></svg>',
  }));
});

async function cart(page: Page, render = false) {
  const product = {
    id: randomUUID(), quantity: 1, image: render ? "/api/design/render/preview/back" : "/storefront/product/atelier-source.png",
    color: "black", price: 16750, name: "Худи Atelier Collaba", inscription: "Пример",
    selection: { kind: "custom", design: { modelId: "atelier-collaba", size: "M", color: "black", inscription: "Пример" } },
  };
  await page.goto("/api/health", { waitUntil: "domcontentloaded" });
  await page.evaluate(product => localStorage.setItem("galina-dropzone-cart", JSON.stringify([product])), product);
  await page.goto("/cart", { waitUntil: "domcontentloaded" });
  const drawer = page.getByRole("dialog", { name: "Оформление заказа" });
  await expect(drawer.getByRole("heading", { name: "Худи Atelier Collaba", exact: true })).toBeVisible({ timeout: 15_000 });
}

test("Гость видит вход и может вернуть товар до исчезновения индикатора", async ({ page }) => {
  await cart(page, true);
  await page.getByRole("button", { name: /Посмотреть обе стороны/ }).click();
  await expect(page.getByRole("button", { name: "Сзади", pressed: true })).toBeVisible();
  await page.getByRole("button", { name: "Спереди" }).click();
  await page.getByRole("button", { name: "Увеличить", exact: true }).click();
  await expect(page.getByRole("button", { name: "Сбросить масштаб" })).toHaveText("150%");
  await page.getByRole("button", { name: "Закрыть просмотр" }).click();
  await page.getByRole("button", { name: /Уменьшить количество/ }).click();
  const bar = page.locator("[data-removing] > span > span");
  const width = (await bar.boundingBox())!.width;
  await expect.poll(async () => (await bar.boundingBox())?.width ?? width).toBeLessThan(width * .9);
  await page.getByRole("button", { name: /Отменить удаление/ }).click();
  await expect(page.getByLabel("Количество вещей")).toHaveText("1");
  await page.getByRole("button", { name: "Войти по почте" }).click();
  await expect(page.getByRole("dialog", { name: "Вход по почте" })).toBeVisible();
  await expect(page.locator("input[type=email]")).toBeVisible();
  const anonymous = await page.request.post("/api/orders", { data: {} });
  expect(anonymous.status()).toBe(401);
});

test("Последняя вещь оставляет поля заказа до конца таймера", async ({ page }) => {
  await page.clock.install();
  await cart(page);
  await page.getByText("Укажите получателя", { exact: true }).click();
  const name = page.getByRole("textbox", { name: "Имя получателя" });
  await name.fill("Имя сохраняется");

  const decrease = page.getByRole("button", { name: /Уменьшить количество/ });
  await decrease.click();
  const undo = page.getByRole("button", { name: /Отменить удаление/ });
  await expect(undo).toBeVisible();
  await expect(name).toBeVisible();
  await expect(name).toHaveValue("Имя сохраняется");
  await expect(page.getByRole("button", { name: "Нет товаров к оплате" })).toBeDisabled();
  await expect(page.getByText("Пока пусто", { exact: true })).toHaveCount(0);

  await undo.click();
  await expect(name).toHaveValue("Имя сохраняется");
  await expect(page.getByRole("button", { name: "Войти по почте" })).toBeEnabled();

  await decrease.click();
  await name.focus();
  await page.clock.fastForward(5_001);
  await expect(page.getByRole("heading", { name: "Пока пусто" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Перейти в каталог" })).toBeFocused();
  await expect(undo).toHaveCount(0);
  await expect(name).toHaveCount(0);
});

test("Сохранённые адреса листаются в одну строку и выбирают адрес", async ({ page, browserName }) => {
  await page.route("**/api/customer", route => route.fulfill({
    json: { customer: { email: "saved-addresses@example.test" } },
  }));
  const addresses = Array.from({ length: 5 }, (_, index) => ({
    id: String(index),
    label: `Мой адрес ${index + 1}`,
    address: `Москва, очень длинная улица, дом ${index + 10}`,
    destination: { city: { code: 44, city: "Москва" }, street: `Тверская ${index + 10}` },
  }));
  await page.route("**/api/customer/settings", route => route.fulfill({
    json: { settings: { addresses, preferredPayment: null, orderNotifications: true, savedPaymentMethods: [] } },
  }));
  await cart(page);
  await page.getByText("Выберите город", { exact: true }).click();
  const list = page.getByRole("group", { name: "Сохранённые адреса" });
  const buttons = list.getByRole("button");
  await expect(buttons).toHaveCount(addresses.length);
  expect(await list.evaluate((element) => {
    const buttons = Array.from(element.querySelectorAll("button"));
    return element.scrollWidth > element.clientWidth &&
      new Set(buttons.map(button => button.getBoundingClientRect().top)).size === 1;
  })).toBeTruthy();
  if (browserName === "chromium") {
    await list.scrollIntoViewIfNeeded();
    const box = (await list.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const y = box.y + box.height / 2;
    const startX = box.x + box.width - 30;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: startX, y }] });
    for (let step = 1; step <= 5; step++) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: startX - step * 30, y }] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
    await expect.poll(() => list.evaluate((row) => row.scrollLeft)).toBeGreaterThan(0);
  }
  const last = buttons.last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(last).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("textbox", { name: "Адрес курьерской доставки" })).toHaveValue("Тверская 14");
  await expect(page.getByText(/Почта подтверждена/)).toHaveCount(0);
});

test("Покупатель выбирает ПВЗ на карте и в списке, оплачивает и повторно видит свои данные", async ({ page }, info) => {
  const path = process.env.DROPZONE_CHECKOUT_TEST_DB ?? process.env.DROPZONE_TEST_DATABASE;
  test.skip(!path, "Укажите только отдельную тестовую базу dev-сервера");
  expect(path).toMatch(/^\.data\/[\w-]+\/(qa|test)[\w-]*\.sqlite$/);
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(await (await page.request.get("/api/delivery/config")).json()).toEqual({ mode: "demo" });
  const old = process.env.DROPZONE_DB_PATH;
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  process.env.DROPZONE_DB_PATH = path;
  const { token, partner } = transaction(db => signInVerifiedPartner(db, randomUUID() + "@example.test"));
  globalThis.galinaDropzoneDatabase?.close();
  globalThis.galinaDropzoneDatabase = undefined;
  if (old) process.env.DROPZONE_DB_PATH = old; else delete process.env.DROPZONE_DB_PATH;
  // Only the two mail endpoints are stubbed. All cart, customer, delivery,
  // order and payment requests use the real local service.
  await page.route("**/api/partner/email-code/request", route => route.fulfill({
    json: { challengeId: randomUUID(), resendAt: new Date(Date.now() + 45_000).toISOString() },
  }));
  await page.route("**/api/partner/email-code/verify", async route => {
    await page.context().addCookies([{ name: partnerSessionCookie, value: token, url: baseURL }]);
    await route.fulfill({ json: { account: partner } });
  });
  await cart(page);
  await page.getByRole("button", { name: "Войти по почте" }).click();
  await page.getByLabel("Электронная почта").fill(partner.email!);
  await page.getByRole("button", { name: "Получить код" }).click();
  await page.getByLabel("Код из письма", { exact: true }).fill("120314");
  await expect(page.getByRole("dialog", { name: "Вход по почте" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Выбрать доставку" })).toBeEnabled();
  await expect(page.getByText(/Почта подтверждена/)).toHaveCount(0);
  await page.getByText("Выберите город", { exact: true }).click();
  await page.getByRole("searchbox", { name: "Город" }).fill("Мос");
  await page.getByRole("button", { name: "Москва", exact: true }).click();
  await page.getByRole("button", { name: "Выбрать пункт выдачи" }).click();
  await expect(page.locator(".leaflet-container canvas")).toBeVisible();
  const marker = await page.locator(".leaflet-container canvas").evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element;
    const pixels = element.getContext("2d")!.getImageData(0, 0, width, height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] !== 255 || pixels[i] !== 21) continue;
      const box = element.getBoundingClientRect();
      return { x: box.left + (i / 4 % width) * box.width / width, y: box.top + Math.floor(i / 4 / width) * box.height / height + 5 };
    }
    return undefined;
  });
  expect(marker).toBeDefined();
  await page.touchscreen.tap(marker!.x, marker!.y);
  await expect(page.getByRole("button", { name: "Получить здесь" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("map.png") });
  await page.getByRole("button", { name: "Список", exact: true }).click();
  await page.getByRole("button", { name: /Тверская/ }).click();
  await page.getByRole("button", { name: "Получить здесь" }).click();
  await expect(page.getByText("Плановая готовность")).toBeVisible();
  await page.getByText("Укажите получателя").click();
  await page.getByRole("textbox", { name: "Имя получателя" }).fill("Покупатель");
  await page.getByRole("textbox", { name: "Телефон" }).fill("+79990000001");
  await page.getByRole("checkbox", { name: /Сохранить недостающие/ }).click();
  await page.getByRole("checkbox", { name: "Согласие с публичной офертой" }).click();
  await page.getByRole("checkbox", { name: "Согласие с политикой конфиденциальности" }).click();
  await page.screenshot({ path: info.outputPath("cart.png") });
  await page.getByRole("button", { name: /К оплате/ }).click();
  await page.getByRole("button", { name: "Подтвердить тестовую оплату" }).click();
  await expect(page.getByText("Заказ оплачен")).toBeVisible();
  const orderId = new URL(page.url()).pathname.split("/").at(-1);
  if (process.env.DROPZONE_CHECKOUT_ADMIN_TEST === "1" && path && orderId) {
    const connection = new DatabaseSync(path);
    const num = connection.prepare("SELECT rowid FROM orders WHERE id=?").get(orderId)!.rowid;
    connection.close();
    const url = "/api/production/admin/orders/" + num + "/operations";
    expect((await page.request.get(url)).status()).toBe(401);
    const credentials = JSON.parse(readFileSync(path.slice(0, path.lastIndexOf("/")) + "/setup.json", "utf8"));
    expect((await page.request.post("/api/production/auth/login", { data: credentials })).status()).toBe(200);
    const action = (data: object) => page.request.post(url, { data });
    expect((await (await page.request.get(url)).json()).stage).toBe("confirmed");
    expect((await action({ action: "plan", date: "2027-01-30" })).status()).toBe(200);
    expect((await action({ action: "shipment" })).status()).toBe(409);
    const partial = { action: "refund", operationId: randomUUID(), amount: 100 };
    expect((await (await action(partial)).json()).remaining).toBe(16650);
    expect((await (await action(partial)).json()).remaining).toBe(16650);
    const result = await (await action({ action: "cancel", operationId: randomUUID(), amount: 16650 })).json();
    expect(result.payment.refunded).toBe(16750);
    expect(result.stage).toBe("cancelled");
    expect((await (await page.request.get("/api/customer/orders/" + orderId)).json()).order.fulfillment.stage).toBe("cancelled");
    await page.request.post("/api/production/auth/logout");
  }
  await cart(page);
  await page.getByText("Покупатель", { exact: true }).click();
  await page.getByRole("checkbox", { name: /другой человек/ }).click();
  await expect(page.getByRole("textbox", { name: "Имя получателя" })).toBeEmpty();
  await page.getByText("Выберите город", { exact: true }).click();
  await page.getByRole("button", { name: /Тверская/ }).click();
  await expect(page.getByText("Плановая готовность")).toBeVisible();
  await page.getByRole("radio", { name: "Курьер" }).click();
  await page.getByRole("textbox", { name: "Адрес курьерской доставки" }).fill("Тверская 10");
  await expect(page.getByRole("button", { name: /К оплате/ })).toHaveText(/17\s*140/);
});

