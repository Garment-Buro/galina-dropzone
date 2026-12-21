import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

const account = { email: "buyer@example.test", displayName: "Покупатель", avatarId: "hoodie", businessProfile: true };
const settings = { addresses: [], savedPaymentMethods: [], preferredPayment: null, orderNotifications: true };
const savedId = "1dad4d1f-3af8-4aeb-a0ae-11d3ba2e3bf0";
const product = "/product/atelier-collaba";

test.use({
  baseURL,
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce",
});

async function swipeBar(page: Page, up = true) {
  const box = await page.locator("[data-cart-drag-handle]").boundingBox();
  if (!box) throw new Error("Панель покупки не видна");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + (up ? -66 : 66), { steps: 6 });
  await page.mouse.up();
}

test("Базовая вещь не предлагает надпись; цвет, детали и покупка доступны в нижней панели", async ({ page }) => {
  await page.goto(product);
  const controls = page.locator('[data-slot="product-customization-controls"]');
  const buy = page.getByRole("button", { name: "Купить" });
  for (const [width, height] of [[320, 568], [568, 320], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(controls.getByRole("group", { name: "Цвет ткани" })).toBeVisible();
    await expect(buy).toBeInViewport({ ratio: 1 });
  }
  await expect(page.getByRole("button", { name: /Добавить надпись|Изменить надпись/ })).toHaveCount(0);
  await controls.locator("label").filter({ has: page.getByRole("radio", { name: "Чёрный" }) }).click();
  await swipeBar(page);
  await expect(page.getByRole("button", { name: "Свернуть сведения о вещи" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Выбери размер и цвет ткани.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("galina-dropzone-cart"))).toBeNull();
  await swipeBar(page, false);
  await expect(page.getByRole("button", { name: "Раскрыть сведения о вещи" })).toHaveAttribute("aria-expanded", "false");
  await swipeBar(page);
  await swipeBar(page);
  await expect(page).toHaveURL(/\/cart/, { timeout: 20_000 });
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
  expect(cart).toHaveLength(1);
  expect(cart[0].quantity).toBe(1);
  expect(cart[0].selection.customization).toMatchObject({ color: "black", lettering: [] });
});

test("Щипок приближает и отдаляет превью, один палец перемещает его", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "CDP нужен для двух одновременных касаний");
  await page.goto(product);
  await expect(page.getByRole("slider")).toHaveCount(0);
  const stage = page.locator("[data-zoomed]");
  const image = stage.getByRole("img");
  const original = (await image.boundingBox())!;
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", xs: number[]) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: xs.map((x, id) => ({ id, x, y: 300 })) });
  await touch("touchStart", [150, 230]);
  await touch("touchMove", [75, 305]);
  await touch("touchEnd", []);
  await expect(stage).toHaveAttribute("data-zoomed", "true");
  const zoomed = (await image.boundingBox())!;
  expect(zoomed.width).toBeGreaterThan(original.width * 2);
  await touch("touchStart", [100]);
  await touch("touchMove", [170]);
  await touch("touchEnd", []);
  expect((await image.boundingBox())!.x).toBeGreaterThan(zoomed.x + 45);
  await expect(page.getByRole("button", { name: /Приблизить вещь|Сбросить масштаб/ })).toHaveCount(0);
  await touch("touchStart", [75, 305]);
  await touch("touchMove", [170, 210]);
  await touch("touchEnd", []);
  await expect(stage).toHaveAttribute("data-zoomed", "false");
  expect((await image.boundingBox())!.width).toBeCloseTo(original.width, 1);
});

test("Посадка худи и джинсов сохраняет рост и ширину в корзине", async ({ page }) => {
  for (const slug of ["atelier-collaba", "rhinestone-denim"]) {
    await page.goto("/product/" + slug);
    await page.getByRole("button", { name: /Размер:/ }).click();
    const modal = page.getByRole("dialog", { name: "Настройка посадки" });
    await expect(modal.getByRole("slider")).toHaveCount(2);
    if (slug === "rhinestone-denim") await expect(modal.getByText("Рукава", { exact: true })).toHaveCount(0);
    await modal.getByRole("button", { name: "L", exact: true }).click();
    const height = modal.getByRole("slider", { name: "Рост, см" });
    await height.press("ArrowRight");
    const lengthCm = Number(await height.inputValue());
    await modal.getByRole("button", { name: "СОХРАНИТЬ" }).click();
    await expect(page.getByRole("button", { name: "Размер: L" })).toBeVisible();
    await page.getByRole("button", { name: "Купить" }).click();
    await expect(page).toHaveURL(/\/cart/, { timeout: 20_000 });
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
    expect(cart.at(-1).selection).toMatchObject({ size: "L", fit: { lengthCm, widthCm: expect.any(Number) } });
  }
});

test("Гостю открывается вход по почте, после сохранения доступны шкаф и удаление", async ({ page }) => {
  let authenticated = false;
  let removed = false;
  await page.route("**/api/customer", route => route.fulfill({ json: { customer: authenticated ? account : null } }));
  await page.route("**/api/partner/email-code/request", route => route.fulfill({
    json: { challengeId: savedId, resendAt: new Date(Date.now() + 60_000).toISOString() },
  }));
  await page.route("**/api/partner/email-code/verify", route => {
    authenticated = true;
    return route.fulfill({ json: { account } });
  });
  await page.route("**/api/customer/configurations", route => {
    if (!authenticated) return route.fulfill({ status: 401, json: { error: "Нужен вход" } });
    return route.fulfill({ json: { configuration: { id: savedId, ...route.request().postDataJSON() } } });
  });
  await page.route("**/api/customer/configurations/" + savedId, route => {
    removed = route.request().method() === "DELETE";
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(product);
  const save = page.getByRole("button", { name: "Сохранить в мой шкаф" });
  await save.click();
  const login = page.getByRole("dialog", { name: "Вход по почте" });
  await login.getByLabel("Электронная почта").fill(account.email);
  await login.getByRole("button", { name: "Получить код" }).click();
  await page.getByLabel("Код из письма", { exact: true }).fill("123456");
  await expect(page.getByRole("button", { name: "Открыть мой шкаф" })).toBeVisible();
  await expect(page.getByText("Сохранено в шкафу", { exact: false })).toHaveCount(0);
  const remove = page.getByRole("button", { name: "Убрать из моего шкафа" });
  await expect(remove.locator("svg")).toHaveAttribute("fill", "currentColor");
  await remove.click();
  await expect(save).toBeVisible();
  expect(removed).toBe(true);
  await expect(page.getByRole("button", { name: "Открыть мой шкаф" })).toHaveCount(0);
});

test("Сохранённая версия открывается с посадкой и закладкой, старая ревизия не попадает в покупку", async ({ page }) => {
  const selection = { kind: "product", size: "L", slug: "atelier-collaba", fit: { sleeveMode: "height", lengthCm: 176, widthCm: 84 } };
  let stale = false;
  await page.route("**/api/customer/configurations/" + savedId, route => route.fulfill({
    json: { configuration: { id: savedId, color: "graphite", price: 16750, selection: { ...selection, constructorDesignId: stale ? savedId : undefined } } },
  }));
  await page.goto(product + "?saved=" + savedId);
  await expect(page.getByRole("button", { name: "Размер: L" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Убрать из моего шкафа" })).toBeVisible();
  stale = true;
  await page.reload();
  await expect(page.getByRole("alert").filter({ hasText: "актуальную версию" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Купить" })).toHaveCount(0);
});

test("У старой сохранённой надписи исходный цвет ткани зафиксирован", async ({ page }) => {
  const customization = { color: "sand", lettering: [{ text: "Анна", font: "grotesk", color: "#ffffff", x: 50, y: 40, scale: 1 }] };
  await page.route("**/api/customer/configurations/" + savedId, route => route.fulfill({
    json: { configuration: { id: savedId, color: "sand", price: 16750,
      selection: { kind: "product", size: "M", slug: "atelier-collaba", customization } } },
  }));
  await page.goto(product + "?saved=" + savedId);
  await expect(page.getByText("Цвет сохранённой конфигурации: Песочный.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Цвет ткани" })).toHaveCount(0);
  await expect(page.getByText("Анна", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Купить" })).toBeEnabled();
});

test("Адреса, способы оплаты и реквизиты показывают только заголовок и основное действие", async ({ page }) => {
  let loads = 0;
  await page.route("**/api/customer", route => route.fulfill({ json: { customer: account } }));
  await page.route("**/api/customer/settings", route => {
    loads++;
    return route.fulfill({ json: { settings } });
  });
  await page.goto("/account");
  const headingMetrics = () => page.getByRole("dialog").getByRole("heading").evaluate(heading => {
    const drawer = heading.closest('[data-slot="drawer-popup"]')!;
    const rect = heading.getBoundingClientRect();
    return [getComputedStyle(heading).fontSize, rect.top - drawer.getBoundingClientRect().top, rect.left];
  });
  await page.getByRole("button", { name: "Мои адреса" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Добавить адрес" })).toBeVisible();
  await expect(dialog.getByText(/Пока нет|Сохранённые адреса/)).toHaveCount(0);
  await expect(dialog.locator('[data-slot="drawer-close"]')).toHaveCount(0);
  const metrics = await headingMetrics();
  const initialLoads = loads;
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Способы оплаты" }).click();
  await expect(dialog.getByRole("button", { name: "Добавить способ оплаты" })).toBeVisible();
  await expect(dialog.getByText(/Пока нет|Основной способ/)).toHaveCount(0);
  await expect(dialog.locator('[data-slot="drawer-close"]')).toHaveCount(0);
  expect(await headingMetrics()).toEqual(metrics);
  expect(loads).toBe(initialLoads);
  await page.keyboard.press("Escape");

  const partner = { ...account, verifiedEmail: true, profileComplete: false, identityId: savedId, payoutLast4: null };
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner } }));
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: {
    partner, items: [], analytics: [], paidOrderCounts: { all: 0, byItem: {} },
    activity: { asOf: new Date().toISOString(), recent: { week: [], month: [] }, days: { all: [], byItem: {} } },
  } }));
  await page.goto("/partner/profile");
  await page.getByRole("button", { name: "Реквизиты для выплат" }).click();
  await expect(dialog.getByText("Заполнить данные партнёра")).toBeVisible();
  await expect(dialog.getByText(/Тестовые счета|Реквизиты пока|Готово/)).toHaveCount(0);
  expect(await headingMetrics()).toEqual(metrics);
});

test("Обложка со спины и персонализация партнёра проходят через примерку, шкаф и корзину", async ({ page }) => {
  test.setTimeout(110_000); // Includes cold compilation of product, render, profile and cart routes.
  test.skip(!isolated, "Для опубликованного тестового дизайна нужна отдельная DROPZONE_TEST_DATABASE.");
  const db = openTestDb();
  const buyer = await fixture(db, page.context());
  const revision = randomUUID();
  const slug = "item-" + revision;
  try {
    await page.goto("/partner/register?from=profile");
    const email = page.getByText(buyer.identity + "@example.test", { exact: false });
    await expect(email).toBeVisible();
    await expect(email).toHaveCSS("white-space", "nowrap");
    await expect(page.getByText("Почта подтверждена", { exact: false })).toHaveCount(0);
    await page.getByRole("radio", { name: "ИП", exact: true }).check();
    await page.getByRole("button", { name: "Продолжить", exact: true }).click();
    await page.getByRole("button", { name: "Другой способ подтверждения" }).click();
    const method = page.getByRole("dialog", { name: "Способ подтверждения" });
    await expect(method).toBeVisible();
    await expect(method.locator("[data-slot=drawer-close]")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // Published before this test begins. Only the single field on the back is editable.
    const modelImages = { front: "/gb-constructor/models/oversize-front.jpeg", back: "/gb-constructor/models/oversize-back.jpeg" };
    const draft = {
      activeView: "back", canvasPixelSize: { width: 800, height: 800 }, modelBounds: { x: 80, y: 30, width: 640, height: 740 },
      customization: {
        kind: "constructor", selectedSize: "M", selectedColor: "Черный", modelImages, totalPrice: 3980,
        canvas: { widthCm: 80, heightCm: 80 }, garment: { widthCm: 64, heightCm: 74 },
        decorations: [{
          uid: "item_1", variantId: "custom_1", categoryId: "prints", view: "back", name: "Анна", price: 80,
          originalWidth: 116, originalHeight: 72, widthCm: 20, heightCm: 12, x: 400, y: 400, scale: 1.75, rotation: 0,
          text: { content: "Анна", editable: true, maxLength: 12, fontId: "mono", fontSize: 40, color: "#ffffff" },
        }],
      },
    };
    const front = await sharp("public" + modelImages.front).webp().toBuffer();
    const back = await sharp("public" + modelImages.back).webp().toBuffer();
    db.prepare(`INSERT INTO partner_items (id,partner_id,slug,name,model_id,color,size,inscription,status)
      VALUES(?,?,?,'Худи с фамилией на спине','garment-buro-6','black','M','','published')`).run(revision, buyer.identity, slug);
    db.prepare(`INSERT INTO partner_constructor_designs(id,item_id,product_id,document,price,size,color,status,current,front,back)
      VALUES(?,?,6,?,3980,'M','black','published',1,?,?)`).run(revision, revision, JSON.stringify(draft), front, back);

    await page.goto("/product/" + slug + "?focus=inscription", { waitUntil: "domcontentloaded" });
    const photo = page.locator("main img[aria-busy=false]").first();
    await expect(photo).toHaveAttribute("src", /\/back$/, { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Добавить надпись" })).toHaveCount(0);
    const example = await photo.getAttribute("src");
    await page.getByRole("button", { name: "Спереди" }).click();
    const controls = page.locator('[data-slot="product-customization-controls"]');
    await controls.getByRole("button", { name: /Анна/ }).click();
    const input = controls.getByLabel("Текст надписи 1");
    await page.getByRole("button", { name: "Готово" }).click();
    const fieldTarget = page.locator('[data-field-target="item_1"]');
    await fieldTarget.click();
    await expect(input).toHaveCount(0);
    await fieldTarget.dblclick();
    await controls.locator("label").filter({ has: page.getByRole("radio", { name: "Ponomar" }) }).click();
    await controls.locator("label").filter({ has: page.getByRole("radio", { name: "Синий" }) }).click();
    await expect(photo).toHaveAttribute("src", /\/back$/, { timeout: 15_000 });
    await expect(input).toHaveAttribute("maxlength", "12");
    // A successful POST alone must not enable an order if the JPEG/WebP
    // render itself fails. Retry the same text without re-entering it.
    await page.route("**/api/design/render/*/back", route => route.fulfill({ status: 503, body: "" }), { times: 1 });
    await input.fill("Ильина");
    await page.getByRole("button", { name: "Готово" }).click();
    const failed = page.getByRole("alert").filter({ hasText: "Не удалось загрузить изображение вещи" });
    await expect(failed).toBeVisible();
    await expect(page.getByRole("button", { name: "Купить" })).toBeDisabled();
    await failed.getByRole("button", { name: "Повторить" }).click();
    await expect(failed).toHaveCount(0);
    await expect(photo).toHaveAttribute("src", /\/back$/, { timeout: 15_000 });
    await photo.evaluate((image: HTMLImageElement) => image.decode());
    const finalImage = (await photo.getAttribute("src"))!;
    expect(finalImage).not.toBe(example);
    await page.getByRole("button", { name: "На модели" }).click();
    const look = page.getByRole("dialog", { name: "На модели" });
    await expect(look.getByRole("img")).toHaveAttribute("src", /\/back\/look$/, { timeout: 15_000 });
    await look.getByRole("img").evaluate((image: HTMLImageElement) => image.decode());
    await look.getByRole("button", { name: "Спереди" }).click();
    await expect(look.getByRole("img")).toHaveAttribute("src", /\/front\/look$/, { timeout: 15_000 });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Сохранить в мой шкаф" }).click();
    await page.getByRole("button", { name: "Открыть мой шкаф" }).click();
    await page.getByRole("link", { name: /Худи с фамилией на спине/ }).click();
    await expect(page.getByRole("button", { name: "Убрать из моего шкафа" })).toBeVisible();
    await expect(controls.getByRole("button", { name: /Ильина/ })).toBeVisible();
    await expect(photo).toHaveAttribute("src", finalImage);
    // The same restored field tools live inside the sticky purchase surface
    // on desktop, with the selected type and ink already applied.
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(await controls.evaluate(element => getComputedStyle(element.parentElement!).position)).toBe("sticky");
    await controls.getByRole("button", { name: /Ильина/ }).click();
    await expect(controls.getByRole("radio", { name: "Ponomar" })).toBeChecked();
    await expect(controls.getByRole("radio", { name: "Синий" })).toBeChecked();
    await controls.getByRole("button", { name: "Готово" }).click();
    await page.getByRole("button", { name: "Купить" }).click();
    await expect(page).toHaveURL(/\/cart/, { timeout: 20_000 });
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
    expect(cart[0].image).toBe(finalImage);
    expect(cart[0].selection.customization).toEqual({ color: "black", lettering: [], fields: { item_1: "Ильина" },
      fieldStyles: { item_1: { fontId: "serif", color: "#2563eb" } } });
  } finally {
    db.prepare("DELETE FROM design_renders WHERE revision=?").run(revision);
    db.prepare("DELETE FROM partner_constructor_designs WHERE id=?").run(revision);
    db.prepare("DELETE FROM visits WHERE item_id=?").run(revision);
    db.prepare("DELETE FROM partner_items WHERE id=?").run(revision);
    buyer.dispose();
  }
});
