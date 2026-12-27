import { chooseSize } from "./choose-size";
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

test("Без поля автора доступен только цвет ткани, панель закреплена при свайпе", async ({ page }) => {
  await page.goto(product);
  await chooseSize(page);
  const edit = page.getByRole("button", { name: "Добавить надпись" });
  const buy = page.getByRole("button", { name: "Изготовить" });
  for (const [width, height] of [[320, 568], [568, 320], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(edit).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Цвет ткани" })).toBeInViewport({ ratio: .99 });
    await expect(buy).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  }
  await page.locator("label").filter({has:page.getByRole("radio",{name:"Молочный"})}).click();
  await expect(page.getByRole("radio",{name:"Молочный"})).toBeChecked();
  const details = page.locator("#product-description");
  const bar = page.locator("[data-purchase-bar]");
  const handle = bar.locator("[aria-controls=product-description]");
  const box = (await handle.boundingBox())!;
  const initial = await bar.boundingBox();
  await page.mouse.move(box.x+20, box.y+10);
  await page.mouse.down();
  await page.mouse.move(box.x+20, box.y-58, { steps: 6 });
  expect(await bar.boundingBox()).toEqual(initial);
  await page.mouse.up();
  await expect(details).toBeHidden();
  await handle.click();
  await expect(details).toBeVisible();
  expect(await bar.boundingBox()).toEqual(initial);
  await handle.click();
  await expect(details).toBeHidden();
  await buy.click();
  await expect(page).toHaveURL(/\/cart/);
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
  expect(cart).toHaveLength(1);
  expect(cart[0].quantity).toBe(1);
  expect(cart[0].selection.customization).toMatchObject({ color:"milk", lettering:[] });
});

test("Щипок приближает превью, один палец перемещает, сброс возвращает его на место", async ({ page, browserName }) => {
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
  await touch("touchStart", [65, 315]);
  await touch("touchMove", [170, 210]);
  await touch("touchEnd", []);
  await expect(stage).toHaveAttribute("data-zoomed", "false");
  expect((await image.boundingBox())!.width).toBeCloseTo(original.width, 1);
});

test.describe("Десктоп", () => {
  test.use({ isMobile: false, hasTouch: false });
  test("Колесо меняет масштаб без лупы и шапки", async ({ page }) => {
    await page.setViewportSize({width:1400,height:890});
    await page.goto(product);
    await expect(page.getByRole("banner")).toHaveCount(0);
    await expect(page.getByRole("button", {name:/масштаб|приблизить/i})).toHaveCount(0);
    const stage = page.locator("[data-zoomed]");
    await stage.hover();
    await page.mouse.wheel(0,-350);
    await expect(stage).toHaveAttribute("data-zoomed","true");
    await page.mouse.wheel(0,600);
    await expect(stage).toHaveAttribute("data-zoomed","false");
  });

});

test.describe("Переход между панелями", () => {
  test.use({ reducedMotion: "no-preference" });
  test("Корзина открывается от края закреплённой панели", async ({page}) => {
    await page.goto(product, {waitUntil:"networkidle"});
    await chooseSize(page);
    const handle = page.locator("[aria-controls=product-description]");
    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await page.locator("#product-description").evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 26, box.y + 10);
    await page.mouse.down();
    // A short pull springs back. A second full swipe opens the cart directly.
    await page.mouse.move(box.x + 26, box.y - 10, { steps: 6 });
    expect((await handle.boundingBox())!.y).toBeLessThan(box.y);
    await page.mouse.up();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await expect.poll(async () => (await handle.boundingBox())!.y).toBeCloseTo(box.y, 0);
    const edge = (await handle.boundingBox())!.y;
    await page.getByRole("button", { name: "Изготовить" }).click();
    const cart = page.locator("[data-cart-from-product]");
    await expect(cart).toBeVisible();
    const origin = await cart.evaluate(el => innerHeight - parseFloat(getComputedStyle(el).getPropertyValue("--checkout-origin")));
    expect(Math.abs(origin - edge)).toBeLessThan(2);
  });
});

test("Посадка худи и джинсов сохраняет длину, рост и ширину в корзине", async ({ page }) => {
  for (const slug of ["atelier-collaba", "rhinestone-denim"]) {
    await page.goto("/product/" + slug);
    await page.getByRole("button", { name: /Размер:/ }).click();
    const modal = page.getByRole("dialog", { name: "Настройка посадки" });
    await expect(modal.getByRole("slider")).toHaveCount(0);
    if (slug === "rhinestone-denim") await expect(modal.getByText("Рукава", { exact: true })).toHaveCount(0);
    await modal.getByRole("button", { name: "L", exact: true }).click();
    await expect(modal.getByRole("slider")).toHaveCount(2);
    const length = modal.getByRole("slider", { name: "Длина" });
    await length.press("ArrowRight");
    await expect(length).toHaveValue("81");
    await expect(length).toHaveAttribute("aria-valuetext", /росту 184 см/);
    await modal.getByRole("button", { name: "СОХРАНИТЬ" }).click();
    await expect(page.getByRole("button", { name: "Размер: L" })).toBeVisible();
    await page.getByRole("button", { name: "Изготовить" }).click();
    await expect(page).toHaveURL(/\/cart/);
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
    expect(cart.at(-1).selection).toMatchObject({ size: "L", fit: { garmentLengthCm: 81, lengthCm: 184, widthCm: expect.any(Number) } });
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
  await chooseSize(page);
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
  await expect(page.getByRole("button", { name: "Изготовить" })).toHaveCount(0);
});

test("Адреса, способы оплаты и реквизиты показывают только заголовок и основное действие", async ({ page }) => {
  let loads = 0;
  await page.route("**/api/customer", route => route.fulfill({ json: { customer: account } }));
  await page.route("**/api/customer/notifications", route => route.fulfill({ json: { notifications: [], unreadCount: 0 } }));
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
  test.skip(!isolated, "Для опубликованного тестового дизайна нужна отдельная DROPZONE_TEST_DATABASE.");
  const db = openTestDb();
  const buyer = await fixture(db, page.context());
  const revision = randomUUID();
  const slug = "item-" + revision;
  try {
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

    await page.goto("/product/" + slug + "?focus=inscription");
    await chooseSize(page);
    const photo = page.locator("main img[aria-busy=false]").first();
    await expect(photo).toHaveAttribute("src", /\/back$/);
    await expect(page.getByRole("button", { name: "Добавить надпись" })).toHaveCount(0);
    const example = await photo.getAttribute("src");
    const target = page.getByRole("button", {name:"Изменить надпись «Анна»"});
    await target.dblclick();
    await expect(page.getByRole("button",{name:/Дублировать|Удалить надпись/})).toHaveCount(0);
    const input = page.getByLabel("Текст надписи 1");
    await expect(input).toHaveAttribute("maxlength", "12");
    // A successful POST alone must not enable an order if the JPEG/WebP
    // render itself fails. Retry the same text without re-entering it.
    await page.route("**/api/design/render/*/back", route => route.fulfill({ status: 503, body: "" }), { times: 1 });
    await input.fill("Ильина");
    await page.getByText("Inter", {exact:true}).click();
    await page.getByLabel("Свой цвет надписи").fill("#ec3737");
    await page.getByRole("button", { name: "Готово" }).click();
    const failed = page.getByRole("alert").filter({ hasText: "Не удалось загрузить изображение вещи" });
    await expect(failed).toBeVisible();
    await expect(page.getByRole("button", { name: "Изготовить" })).toBeDisabled();
    await failed.getByRole("button", { name: "Повторить" }).click();
    await expect(failed).toHaveCount(0);
    await expect(photo).toHaveAttribute("src", /\/back$/);
    await photo.evaluate((image: HTMLImageElement) => image.decode());
    const finalImage = (await photo.getAttribute("src"))!;
    expect(finalImage).not.toBe(example);
    await page.getByRole("button", { name: "На модели" }).click();
    const look = page.getByRole("dialog", { name: "На модели" });
    await expect(look.getByRole("img")).toHaveAttribute("src", /\/back\/look$/);
    await look.getByRole("img").evaluate((image: HTMLImageElement) => image.decode());
    await look.getByRole("button", { name: "Спереди" }).click();
    await expect(look.getByRole("img")).toHaveAttribute("src", /\/front\/look$/);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Сохранить в мой шкаф" }).click();
    await page.getByRole("button", { name: "Открыть мой шкаф" }).click();
    await page.getByRole("link", { name: /Худи с фамилией на спине/ }).click();
    await expect(page.getByRole("button", { name: "Убрать из моего шкафа" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Изменить надпись «Ильина»" })).toBeVisible();
    await expect(photo).toHaveAttribute("src", finalImage);
    await page.getByRole("button", { name: "Изготовить" }).click();
    await expect(page).toHaveURL(/\/cart/);
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
    expect(cart[0].image).toBe(finalImage);
    expect(cart[0].selection.customization).toEqual({ color: "black", lettering: [], fields: { item_1: "Ильина" }, fieldStyles: { item_1: {fontId:"inter",color:"#ec3737"} } });
  } finally {
    db.prepare("DELETE FROM design_renders WHERE revision=?").run(revision);
    db.prepare("DELETE FROM partner_constructor_designs WHERE id=?").run(revision);
    db.prepare("DELETE FROM visits WHERE item_id=?").run(revision);
    db.prepare("DELETE FROM partner_items WHERE id=?").run(revision);
    buyer.dispose();
  }
});

test("Краткий текст способов оплаты и приглашение выбрать модель в разделе о приложении", async ({ page }, info) => {
  await page.route("**/api/customer", route => route.fulfill({ json: { customer: account } }));
  await page.route("**/api/customer/notifications", route => route.fulfill({ json: { notifications: [], unreadCount: 0 } }));
  await page.route("**/api/customer/settings", route => route.fulfill({ json: { settings: { ...settings, paymentWidget: true } } }));
  await page.goto("/account");
  await page.getByRole("button", { name: "Способы оплаты" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Способы оплаты пока не добавлены.")).toBeVisible();
  await expect(dialog.getByText(/ЮKassa/)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("payments.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "О приложении" }).click();
  await expect(page.getByRole("heading", { name: "Сошьём по-твоему" })).toBeVisible();
  const link = page.getByRole("link", { name: "Выбрать модель" });
  await expect(link).toHaveAttribute("href", "/");
  await expect(link).toBeInViewport();
  await page.screenshot({ path: info.outputPath("about.png") });
});
