import { expect, test, type Page } from "@playwright/test";
import { baseURL } from "./account-fixture";

test.use({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

const partner = {
  identityId: "author", displayName: "Автор", avatarId: "hoodie", verifiedEmail: true,
  email: "author@example.test", profileComplete: false, age: null, payoutLast4: null,
};
const draft = {
  id: "sample", name: "Первое худи", status: "draft", slug: "first", price: 3900, links: [],
  modelId: "atelier-collaba", color: "graphite", image: "/storefront/product/atelier-source.png", size: "M", inscription: "",
};
const dashboard = {
  partner, items: [], analytics: [], paidOrderCounts: { all: 0, byItem: {} },
  activity: { asOf: "2026-12-15", recent: { week: [], month: [] }, days: { all: [], byItem: {} } },
};

function offer(page: Page) {
  return page.getByRole("dialog", { name: "Твоя идея. Твоя цена." });
}

async function mockDashboard(page: Page, items: typeof draft[] = []) {
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner } }));
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: { ...dashboard, items } }));
}

test("Пример на худи начинает меняться через секунду и учитывает настройку движения", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install({ time: new Date("2026-12-15T10:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-15T10:01:00Z"));
  const hydrated = page.waitForResponse("**/api/partner/me");
  await page.goto("/");
  await hydrated;
  const example = page.locator('[data-hood-inscription] span[aria-hidden="true"]');
  await expect(example).toHaveText("Добавить текст");
  await page.clock.runFor(999);
  await expect(example).toHaveText("Добавить текст");
  await page.clock.runFor(1);
  await expect(example).toHaveText("Добавить текс");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(example).toHaveText("Добавить текст");
  await page.clock.runFor(3000);
  await expect(example).toHaveText("Добавить текст");
});

test("В пустом кабинете окно появляется при каждом входе в изделия, но не при обновлении данных", async ({ page }) => {
  await mockDashboard(page);
  await page.goto("/partner");
  await expect(offer(page).getByRole("heading")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(offer(page).getByRole("button", { name: "Закрыть" })).toBeFocused();
  await offer(page).getByRole("button", { name: "Позже" }).click();
  await expect(page.getByText(/Предпросмотр «Твоя идея/)).toHaveCount(0);
  await expect(page.locator("#partner-create-item")).toBeFocused();
  const refresh = page.waitForResponse("**/api/partner/dashboard");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await refresh;
  await expect(offer(page)).toBeHidden();
  await page.getByRole("link", { name: "Финансы" }).click();
  await expect(page.getByText("Доход", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Изделия", exact: true }).click();
  await offer(page).getByRole("button", { name: "Закрыть" }).click();
  await page.getByRole("link", { name: "Аналитика", exact: true }).click();
  await expect(page.getByText("Твой заработок")).toBeVisible();
  await page.goBack();
  await expect(offer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(offer(page)).toBeHidden();
  await page.reload();
  await expect(offer(page)).toBeVisible();
});

test("Калькулятор передаёт надпись в пустую мастерскую и добавляет её после выбора основы", async ({ page }) => {
  await mockDashboard(page);
  await page.goto("/partner");
  await offer(page).getByLabel("Надпись на худи").fill("Лето");
  await offer(page).getByRole("link", { name: "Создать свою вещь" }).click();
  await expect(page).toHaveURL("/constructor?mode=partner&focus=inscription");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /^Основа/ }).click();
  const picker = page.getByRole("region", { name: "Выбор основы" });
  await picker.getByText("Худи оверсайз на молнии").click();
  await expect(page.locator("[data-hardware]").getByAltText("Лето")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Прежняя ссылка и возврат по истории ведут на пустую сцену", async ({ page }) => {
  await mockDashboard(page);
  await page.goto("/partner?create=1");
  await expect(page).toHaveURL("/constructor?mode=partner");
  await expect(page.getByRole("button", { name: /^Основа/ })).toBeVisible();
  await page.goto("/partner");
  await offer(page).getByRole("button", { name: "Позже" }).click();
  await page.locator("#partner-create-item").click();
  await expect(page.getByRole("button", { name: /^Основа/ })).toBeVisible();
  await page.goBack();
  await expect(offer(page)).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("button", { name: /^Основа/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Черновик и опубликованная вещь по отдельности исключают показ даже по прежней ссылке", async ({ page }) => {
  const items = [{ ...draft }];
  await mockDashboard(page, items);
  for (const status of ["draft", "published"]) {
    items[0].status = status;
    await page.goto("/partner?intro=1");
    await expect(page.getByRole("link", { name: /Первое худи/ })).toBeVisible();
    await expect(page.locator('[data-overlay="offer"]')).toHaveCount(0);
    await expect(page.getByText(/Предпросмотр «Твоя идея/)).toHaveCount(0);
  }
});

test("Повтор загрузки изделий не подменяет профиль гостевым кабинетом", async ({ page }) => {
  await mockDashboard(page, [draft]);
  await page.route("**/api/partner/dashboard", route => route.fulfill({ status: 503, json: { error: "Ошибка загрузки" } }));
  await page.goto("/partner");
  await expect(page.getByText("Ошибка загрузки")).toBeVisible();
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/partner/dashboard", async route => {
    await pending;
    await route.fulfill({ json: { ...dashboard, items: [draft] } });
  });
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.locator('main[aria-busy="true"]')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  release();
  await expect(page.getByRole("link", { name: /Первое худи/ })).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
});

test("При сохранении первого гостевого черновика не мелькает окно пустого кабинета", async ({ page }) => {
  const items: typeof draft[] = [];
  await mockDashboard(page, items);
  await page.addInitScript(item => {
    sessionStorage.setItem("dropzone:guest-partner-draft", JSON.stringify({ ...item, requestId: crypto.randomUUID() }));
    new MutationObserver(() => {
      if (document.querySelector('[data-overlay="offer"]')) document.documentElement.dataset.offerShown = "true";
    }).observe(document, { childList: true, subtree: true });
  }, draft);
  await page.route("**/api/partner/items", route => {
    items.push(draft);
    return route.fulfill({ json: { item: draft } });
  });
  await page.goto("/partner?save=draft");
  await expect(page).toHaveURL("/partner");
  await expect(page.getByText("Черновик «Первое худи» сохранён.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Первое худи/ })).toBeVisible();
  expect(await page.locator("html").getAttribute("data-offer-shown")).toBeNull();
});

test("Смена аккаунта во время сохранения не переносит черновик и сообщение в другой профиль", async ({ page }) => {
  await mockDashboard(page);
  await page.addInitScript(item => {
    sessionStorage.setItem("dropzone:guest-partner-draft", JSON.stringify({ ...item, requestId: crypto.randomUUID() }));
  }, draft);
  let release!: () => void;
  let saves = 0;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/partner/items", async route => {
    saves++;
    await pending;
    await route.fulfill({ json: { item: draft } });
  });
  const saving = page.waitForRequest("**/api/partner/items");
  await page.goto("/partner?save=draft");
  await saving;
  const another = { ...partner, identityId: "another" };
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner: another } }));
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: {
    ...dashboard, partner: another, items: [{ ...draft, id: "another", name: "Второе худи" }],
  } }));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("link", { name: /Второе худи/ })).toBeVisible();
  release();
  await page.waitForFunction(() => sessionStorage.getItem("dropzone:guest-partner-draft") === null);
  await expect(page).toHaveURL("/partner");
  await expect(page.getByText(/Первое худи/)).toHaveCount(0);
  expect(saves).toBe(1);
});

test("Цвет кнопок профиля и реквизитов совпадает с изделиями, тёмные блоки финансов — с аналитикой", async ({ page }, testInfo) => {
  await mockDashboard(page, [draft]);
  await page.goto("/partner");
  const action = page.getByRole("link", { name: "Заполнить данные партнёра" });
  const color = await action.evaluate(node => getComputedStyle(node).backgroundColor);
  expect(color).toBe("rgb(255, 135, 60)");
  await page.getByRole("link", { name: "Профиль", exact: true }).click();
  await expect(page.getByText("Данные партнёра пока не заполнены.")).toBeVisible();
  await expect(action).toHaveCSS("background-color", color);
  await page.screenshot({ path: testInfo.outputPath("profile.png") });
  await page.getByRole("button", { name: "Реквизиты для выплат" }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: "Заполнить данные партнёра" })).toHaveCSS("background-color", color);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Аналитика", exact: true }).click();
  const dark = page.locator('main [data-tone="dark"]');
  await expect(dark).toContainText("Твой заработок");
  const background = await dark.evaluate(node => getComputedStyle(node).backgroundColor);
  await page.getByRole("link", { name: "Финансы", exact: true }).click();
  await expect(dark).toHaveCount(3);
  for (const panel of await dark.all()) await expect(panel).toHaveCSS("background-color", background);
  await page.screenshot({ path: testInfo.outputPath("finance.png") });
});

test("График анимирует смену показателя и периода, карточки финансов повторяют радиусы аналитики", async ({ page }) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  const profile = { ...partner, verificationMethod: "fns", taxStatus: "ip" };
  const all = [
    { date: "2026-12-10", visits: 20, convertedVisits: 1, paidOrders: 1, commission: 120 },
    { date: "2026-12-15", visits: 8, convertedVisits: 3, paidOrders: 3, commission: 360 },
  ];
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner: profile } }));
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: {
    ...dashboard, partner: profile, items: [draft], activity: { ...dashboard.activity, days: { all, byItem: {} } },
  } }));
  await page.goto("/partner/analytics");
  const bars = page.locator('ol[aria-labelledby="cabinet-chart-title"]');
  await expect(bars.locator("li")).toHaveCount(7);
  const panelRadius = await page.locator('main [data-tone="dark"]').first().evaluate(node => getComputedStyle(node).borderRadius);
  const statRadius = await page.locator('main dl > div').first().evaluate(node => getComputedStyle(node).borderRadius);
  for (const label of ["Переходы","30 дней","Всё время","7 дней","Заказы"]) {
    const previous = await bars.elementHandle();
    await page.locator("fieldset label").getByText(label,{exact:true}).click();
    await previous.waitForElementState("hidden");
    await expect(bars.locator('span[style*="bar-fraction"]').first()).not.toHaveCSS("animation-name","none");
  }
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(bars.locator('span[style*="bar-fraction"]').first()).toHaveCSS("animation-name","none");
  await page.getByRole("link",{name:"Финансы",exact:true}).click();
  await expect(page.getByText("Доход",{exact:true})).toBeVisible();
  const panels = page.locator('main [data-tone="dark"]:not(dl > div)');
  await expect(panels).toHaveCount(2);
  for (const panel of await panels.all()) await expect(panel).toHaveCSS("border-radius", panelRadius);
  await expect(page.locator('main dl > div').first()).toHaveCSS("border-radius", statRadius);
  await page.getByRole("link", { name: "Профиль", exact: true }).click();
  await expect(page.getByText("ИП", { exact: true })).toBeVisible();
  await expect(page.getByText("Проверка статуса")).toHaveCount(0);
});

test("Назад из вещи возвращает в аналитику с периодом, прямая ссылка ведёт на главную", async ({ page }) => {
  await mockDashboard(page, [{ ...draft, slug: "atelier-collaba", status: "published" }]);
  const source = "/partner/analytics/sample?period=month";
  await page.goto("/partner");
  await page.getByRole("link", { name: "Аналитика", exact: true }).click();
  await page.getByRole("combobox", { name: "Изделие" }).selectOption("sample");
  await page.locator("fieldset label").getByText("30 дней", { exact: true }).click();
  await expect(page).toHaveURL(source);
  const open = page.getByRole("link", { name: /Открыть вещь/ });
  await open.click();
  const back = page.getByRole("link", { name: "Назад", exact: true });
  await expect(page).toHaveURL("/product/atelier-collaba");
  await back.click();
  await expect(page).toHaveURL(source);
  await expect(page.getByRole("radio", { name: "30 дней" })).toBeChecked();
  await open.click();
  await expect(back).toBeVisible();
  await page.reload();
  await back.click();
  await expect(page).toHaveURL(source);
  await expect(open).toBeVisible();
  await page.goto("/product/atelier-collaba?utm_source=direct");
  await back.click();
  await expect(page).toHaveURL("/");
});

test("Каталог сохраняет исходный адрес, в новой вкладке возврат ведёт на главную", async ({page}) => {
  const start = "/?utm_source=catalog";
  await page.goto(start);
  await page.locator("a[data-product]").first().click();
  await expect(page).toHaveURL(/\/product\//);
  const tab = await page.context().newPage();
  await tab.goto(page.url());
  await tab.getByRole("link", { name: "Назад", exact: true }).click();
  await expect(tab).toHaveURL("/");
  await tab.close();
  await page.getByRole("link", { name: "Назад", exact: true }).click();
  await expect(page).toHaveURL(start);
});
