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
  await page.goto("/");
  await page.evaluate(product => localStorage.setItem("galina-dropzone-cart", JSON.stringify([product])), product);
  await page.goto("/cart");
  await expect(page.getByText("Худи Atelier Collaba", { exact: true }).first()).toBeVisible();
}

test("Гость видит вход и может вернуть изделие до исчезновения индикатора", async ({ page }) => {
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

test("При удалении последней вещи форма остаётся до конца отсчёта и переживает отмену", async ({ page }) => {
  await cart(page);
  const details = page.getByText("Дополнительные детали", { exact: true });
  const caption = page.getByText("Размер: M", { exact: true });
  const textStyle = (node: Element) => {
    const { color, fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(node);
    return { color, fontSize, fontWeight, lineHeight, letterSpacing };
  };
  expect(await details.evaluate(textStyle)).toEqual(await caption.evaluate(textStyle));
  await details.click();
  const inscription = page.getByText("Надпись «Пример»", { exact: true });
  expect(await inscription.evaluate(textStyle)).toEqual(await caption.evaluate(textStyle));
  await page.getByText("Укажите получателя").click();
  const phone = page.getByRole("textbox", { name: "Телефон" });
  await phone.fill("+79990000001");
  const remove = page.getByRole("button", { name: /Уменьшить количество/ });
  const login = page.getByRole("button", { name: "Войти по почте" });
  await remove.click();
  await expect(page.getByText("Пока пусто")).toHaveCount(0);
  await expect(inscription).toBeVisible();
  await expect(page.getByText("Выберите город", { exact: true })).toBeVisible();
  await expect(phone).toBeVisible();
  await expect(login).toBeDisabled();
  await page.getByRole("button", { name: /Отменить удаление/ }).click();
  await expect(phone).toHaveValue("+7 999 000 00 01");
  await expect(login).toBeEnabled();
  await remove.click();
  await expect(phone).toBeVisible();
  await expect(page.getByText("Пока пусто")).toBeVisible({ timeout: 8000 });
  await expect(phone).toHaveCount(0);
  await expect(login).toHaveCount(0);
});

test("Сохранённые адреса прокручиваются в один ряд и переключают способ доставки", async ({ page }) => {
  const city = { code: 44, city: "Москва" };
  const addresses = [
    { id: randomUUID(), label: "СДЭК · Москва", address: "Москва, ул. Тверская, 18", destination: { city, pointCode: "DEMO-MSK-02" } },
    ...["Работа", "Мастерская", "Дом"].map((label, index) => {
      const street = "ул. Большая Дмитровка, дом " + (index + 1) + ", строение 8, квартира 10";
      return { id: randomUUID(), label, address: "Москва, " + street, destination: { city, street } };
    }),
  ];
  await page.route("**/api/customer", route => route.fulfill({ json: { customer: { email: "buyer@example.test" } } }));
  await page.route("**/api/customer/settings", route => route.fulfill({ json: { settings: { addresses, preferredPayment: "card" } } }));
  await page.route("**/api/delivery/quote", route => route.fulfill({ json: { quote: {
    id: randomUUID(), subtotal: 16750, price: 390, expiresAt: Date.now() + 60000, productionDays: 5,
  } } }));
  await cart(page);
  await page.getByText("Выберите город", { exact: true }).click();
  const rail = page.getByRole("group", { name: "Сохранённые адреса" });
  const buttons = rail.getByRole("button");
  await expect(buttons).toHaveCount(4);
  await expect(rail.locator("svg")).toHaveCount(4);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => rail.evaluate(element => {
      const rows = new Set(Array.from(element.children, item => item.getBoundingClientRect().top));
      return rows.size === 1 && element.scrollWidth > element.clientWidth && element.clientWidth < innerWidth;
    })).toBe(true);
  }
  await buttons.first().click();
  await expect(page.getByRole("radio", { name: "Пункт выдачи" })).toBeChecked();
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Изменить пункт выдачи" })).toBeVisible();
  await page.getByRole("button", { name: "Следующий адрес" }).click();
  await expect.poll(() => rail.evaluate(element => element.scrollLeft)).toBeGreaterThan(10);
  await buttons.last().click();
  await expect(page.getByRole("radio", { name: "Курьер" })).toBeChecked();
  await expect(buttons.first()).toHaveAttribute("aria-pressed", "false");
  await expect(buttons.last()).toHaveAttribute("aria-pressed", "true");
  const address = page.getByRole("textbox", { name: "Адрес курьерской доставки" });
  await expect(address).toHaveValue("ул. Большая Дмитровка, дом 3, строение 8, квартира 10");
  await address.fill("ул. Тверская, 10");
  await expect(buttons.last()).toHaveAttribute("aria-pressed", "false");
});

test("После смены аккаунта в другой вкладке корзина очищает контакты и согласия", async ({ page }) => {
  let name = "Анна";
  await page.route("**/api/customer", route => route.fulfill({ json: { customer: { email: name + "@example.test" } } }));
  await page.route("**/api/customer/settings", route => route.fulfill({ json: { settings: {
    addresses: [], contact: { name, phone: "+79991110000" },
  } } }));
  await cart(page);
  const field = page.getByRole("textbox", { name: "ФИО получателя" });
  await page.getByText("Анна", { exact:false }).first().click();
  await expect(field).toHaveValue("Анна");
  const consent = page.getByRole("checkbox", { name: "Согласие с публичной офертой" });
  await consent.click();
  name = "Иван";
  await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", { key: "dropzone:session-changed" })));
  await page.getByText("Иван", {exact:false}).first().click();
  await expect(field).toHaveValue("Иван");
  await expect(consent).not.toBeChecked();
  await expect(page.getByText("Анна", {exact:false})).toHaveCount(0);
});

test("На десктопе вход скрывает корзину и возвращает заполненную форму", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await cart(page);
  await expect(page.getByText("Подтвердить почту для заказа")).toHaveCount(0);
  await page.getByText("Укажите получателя").click();
  const phone = page.getByRole("textbox", { name: "Телефон" });
  await expect.poll(() => phone.evaluate(el => getComputedStyle(el, "::placeholder").fontWeight)).toBe("400");
  await phone.fill("+79990000001");
  const login = page.getByRole("button", { name: "Войти по почте" });
  await login.click();
  await expect(page.getByRole("dialog", { name: "Вход по почте" })).toBeVisible();
  const address = page.getByLabel("Электронная почта", { exact: true });
  await address.fill("test@gmail.ru");
  const suggestion = page.getByRole("button", { name: "Заменить на @gmail.com" });
  await expect(suggestion).toBeVisible();
  await expect(address).toHaveValue("test@gmail.ru");
  await suggestion.click();
  await expect(address).toHaveValue("test@gmail.com");
  await expect(suggestion).toHaveCount(0);
  await expect(page.locator("form fieldset").first()).toBeHidden();
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(login).toBeFocused();
  await expect(phone).toHaveValue("+7 999 000 00 01");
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
  await expect(page.getByRole("button", { name: "Выбрать доставку" })).toBeVisible();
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
  const recipient = page.getByRole("textbox", { name: "ФИО получателя" });
  await recipient.fill("Иван");
  const phone = page.getByRole("textbox", { name: "Телефон" });
  await phone.pressSequentially("89990000001");
  await expect(phone).toHaveValue("+7 999 000 00 01");
  await page.getByRole("button", { name: /Оплатить/ }).click();
  await expect(recipient).toBeFocused();
  await recipient.fill("Иванов Иван Иванович");
  await expect(page.getByRole("checkbox", { name: /Сохранить недостающие/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Согласие с публичной офертой" }).click();
  await page.getByRole("checkbox", { name: "Согласие с политикой конфиденциальности" }).click();
  await page.screenshot({ path: info.outputPath("cart.png") });
  const submitted = page.waitForRequest(request => request.url().endsWith("/api/orders") && request.method() === "POST");
  await page.getByRole("button", { name: /Оплатить/ }).click();
  const data = (await submitted).postDataJSON();
  expect(data.expectedEmail).toBe(partner.email);
  expect(data.checkout.recipient).toEqual({name:"Иванов Иван Иванович",phone:"+79990000001"});
  const changed = await page.request.post("/api/orders", { data: { ...data, expectedEmail: "other@example.test" } });
  expect(changed.status()).toBe(401);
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
  await page.getByText("Иванов Иван Иванович", { exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /другой человек/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "ФИО получателя" })).toHaveValue("Иванов Иван Иванович");
  await page.getByText("Выберите город", { exact: true }).click();
  await page.getByRole("button", { name: /Тверская/ }).click();
  await expect(page.getByText("Плановая готовность")).toBeVisible();
  await page.getByRole("radio", { name: "Курьер" }).click();
  await page.getByRole("textbox", { name: "Адрес курьерской доставки" }).fill("Тверская 10");
  await expect(page.getByRole("button", { name: /Оплатить/ })).toHaveText(/17\s*140/);
});

