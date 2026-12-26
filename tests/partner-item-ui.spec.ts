import { expect, test } from "@playwright/test";

const baseURL = process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000";
test.use({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

const front = "/gb-constructor/models/straight-front.jpeg";
const back = "/gb-constructor/models/straight-back.jpeg";
const draft = {
  id: "sample", name: "Худи № 7", status: "draft", slug: "sample-7", price: 3900,
  modelId: "garment-buro-7", color: "black", image: front, size: "M", links: [],
};
const published = { ...draft, id: "published", name: "Худи на молнии · Зимняя коллекция", status: "published", slug: "winter" };
const partner = { identityId: "test", displayName: "Партнёр", verifiedEmail: true, profileComplete: true };

test.beforeEach(async ({ page }) => {
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner } }));
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: {
    partner, items: [draft, published], analytics: [], paidOrderCounts: { all: 0, byItem: {} },
    activity: { asOf: "2026-12-15", recent: { week: [], month: [] }, days: { all: [], byItem: {} } },
  } }));
  const product = { ...draft, defaultSize: "M", constructorDesignId: "design" };
  await page.route("**/api/partner/items/sample", route => {
    if (route.request().method() === "POST") {
      const change = route.request().postDataJSON();
      expect(change).toMatchObject({ action: "rename", revision: "design" });
      product.name = change.name;
    }
    return route.fulfill({ json: { product, revision: "design", notes: [] } });
  });
  await page.route("**/api/gb-preview/design/*", route => route.fulfill({ path: "public" + (route.request().url().endsWith("back") ? back : front) }));
  await page.route("**/api/design/preview", route => route.fulfill({ json: { front, back } }));
});

test("В изделиях видны фото, название, цена и статус, действия открываются в шторке", async ({ page }, info) => {
  const sample = { ...draft, id: "ordered", name: "Пробное худи", hasSample: true, cardImage: back };
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: {
    partner, items: [draft, published, sample], analytics: [], paidOrderCounts: { all: 0, byItem: {} },
    activity: { asOf: "2026-12-15", recent: { week: [], month: [] }, days: { all: [], byItem: {} } },
  } }));
  await page.goto("/partner");
  const tiles = page.getByRole("article");
  await expect(tiles).toHaveCount(3);
  for (const [index, label] of ["Черновик", "Опубликовано", "Образец"].entries()) {
    await expect(tiles.nth(index)).toContainText(label);
    await expect(tiles.nth(index)).not.toContainText(/Просмотры|Заказы/);
    await expect(tiles.nth(index).locator("img")).toBeVisible();
  }
  await expect(tiles.last().locator("img")).toHaveAttribute("src", back);
  for (const width of [320,390,1280]) {
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath("tiles-"+width+".png")});
    const edit = tiles.first().getByRole("button", {name:/Изменить/});
    await edit.click();
    const sheet = page.getByRole("dialog",{name:"Изменить изделие"});
    if (width < 768) await expect(sheet.locator("[data-slot=drawer-bar]")).toBeVisible();
    else await expect(sheet).toBeInViewport({ratio:1});
    await expect(sheet.getByRole("button",{name:/Назад|Закрыть/})).toHaveCount(0);
    await expect(sheet.getByRole("link",{name:"Изменить дизайн"})).toHaveAttribute("href",/item=sample$/);
    await page.screenshot({path:info.outputPath("drawer-"+width+".png")});
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(edit).toBeFocused();
  }
  await tiles.nth(1).getByRole("button", {name:/Изменить/}).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link",{name:"Изменить дизайн"})).toHaveCount(0);
  await dialog.getByRole("button",{name:"Создать UTM-ссылку"}).click();
  await expect(dialog.locator("form input").first()).toBeVisible();
  await dialog.getByRole("button",{name:"Отмена"}).click();
  await dialog.getByRole("link",{name:"Аналитика"}).click();
  await expect(page).toHaveURL(/analytics\/published/);
  await expect(dialog).toBeHidden();
});

test("Готовое фото видно без повторной генерации, на витрину оно попадает по выбору автора", async ({ page }) => {
  const actions: string[] = [];
  const photo = { id: "photo", state: "pending", selected: false };
  await page.route("**/api/partner/items/sample", route => route.fulfill({ json: {
    id: draft.id, product: { ...draft, defaultSize: "M", constructorDesignId: "design" },
    revision: "design", notes: [], profileComplete: true,
    studio: { enabled: true, latest: { front: photo }, selected: {} },
  } }));
  await page.route("**/api/design/photo/photo", route => route.fulfill({ path: "public" + front }));
  await page.route("**/api/design/photo", route => {
    const { action } = route.request().postDataJSON();
    actions.push(action);
    const selected = action === "select";
    return route.fulfill({ json: {
      enabled: true, latest: { front: { ...photo, state: "ready", selected } },
      selected: selected ? { front: photo.id } : {},
    } });
  });
  await page.goto("/partner/items/sample");
  await expect(page.getByRole("button", { name: /Готовим фото/ })).toBeVisible();
  const ready = page.getByRole("button", { name: /Фото готово/ });
  await expect(ready).toContainText("Посмотреть и добавить", { timeout: 10000 });
  await expect(ready.locator("img")).toBeVisible();
  expect(actions).toEqual(["check"]);
  await ready.click();
  await page.getByRole("button", { name: "Добавить в карточку" }).click();
  await expect(page.getByText("Фото появится в карточке после публикации.")).toBeVisible();
  expect(actions).toEqual(["check", "select"]);
});

test("Переключение ракурса не меняет цвет кнопки заказа и сохраняет проверку превью", async ({ page }) => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**" + back, async route => {
    await wait;
    await route.continue();
  });
  await page.goto("/partner/items/sample");
  const order = page.getByRole("button", { name: "Заказать образец", exact: true });
  await expect(order).toBeEnabled();
  const style = () => order.evaluate(button => {
    const { backgroundColor, color, opacity, borderWidth, boxShadow } = getComputedStyle(button);
    return { backgroundColor, color, opacity, borderWidth, boxShadow };
  });
  const initial = await style();
  expect(initial).toMatchObject({ opacity: "1", borderWidth: "0px", boxShadow: "none" });
  await page.getByRole("button", { name: "Сзади" }).click();
  await expect(order).toBeDisabled();
  expect(await style()).toEqual(initial);
  release();
  await expect(order).toBeEnabled();
  await page.getByRole("button", { name: "Спереди" }).click();
  await expect(order).toBeEnabled();
  expect(await style()).toEqual(initial);
  await page.route("**/api/design/preview", route => route.fulfill({ json: { front: "/failed-look.webp", back } }));
  await page.route("**/failed-look.webp", route => route.abort());
  await page.getByRole("button", { name: "На модели" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Не удалось загрузить изображение вещи" })).toBeVisible();
  await expect(order).toBeDisabled();
});

test("Название меняется в шторке без крестика, отмена сохраняет прежнее имя", async ({ page }, testInfo) => {
  await page.goto("/partner/items/sample");
  const trigger = page.getByRole("button", { name: "Изменить название" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Изменить название" });
  const title = dialog.getByRole("textbox", { name: "Название вещи" });
  await expect(title).toHaveValue(draft.name);
  await expect(dialog.locator("[data-slot=drawer-bar]")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Закрыть|Close/ })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("rename.png") });
  await title.fill("   ");
  await expect(dialog.getByRole("button", { name: "Сохранить" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(title).toHaveValue(draft.name);
  await title.fill("  Новое имя  ");
  await title.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Новое имя", level: 2 })).toBeVisible();
});

test("Аналитика ведёт на витрину опубликованной вещи или в карточку черновика", async ({ page }, testInfo) => {
  await page.goto("/partner/analytics?period=month");
  await page.getByRole("link", { name: /Худи на молнии/ }).click();
  await expect(page).toHaveURL(/analytics\/published\?period=month$/);
  const item = page.getByRole("link", { name: /Открыть вещь/ });
  await expect(item).toHaveAttribute("href", "/product/winter");
  await expect(item.locator("img")).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(item).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("analytics-" + width + ".png") });
  }
  const select = page.getByRole("combobox", { name: "Изделие" });
  await select.selectOption(draft.id);
  await expect(page).toHaveURL(/analytics\/sample\?period=month$/);
  await expect(item).toHaveCount(0);
  await expect(page.getByRole("link", { name: /К черновику/ })).toHaveAttribute("href", "/partner/items/sample");
  await select.selectOption("");
  await expect(page.getByRole("heading", { name: "Твои изделия" })).toBeVisible();
});
