import { expect, test } from "@playwright/test";
import type { ConstructorSave } from "../lib/gb-constructor/snapshot";
import { printIssue } from "../lib/gb-constructor/print-area";

test.use({
  baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});

test("Главная и кабинет сначала предлагают выбрать одну из трёх основ", async ({ page }) => {
  const picker = page.getByRole("dialog", { name: "Выбор основы" });
  for (const path of ["/", "/partner"]) {
    await page.goto(path);
    const entries = page.getByRole("link", { name: "Создать вещь", exact: true });
    const count = path === "/" ? 2 : 1;
    await expect(entries).toHaveCount(count);
    for (let index = 0; index < count; index++) {
      await entries.nth(index).click();
      await expect(picker.getByRole("radio")).toHaveCount(3);
      await expect(picker.getByRole("button", { name: "Далее" })).toBeDisabled();
      await picker.getByRole("radio", { name: /Приталенное/ }).check();
      await picker.getByRole("button", { name: "Сетка" }).click();
      await expect(picker.getByRole("radio", { checked: true })).toBeInViewport();
      await picker.getByLabel("Крой худи").selectOption("Прямое");
      await expect(picker.getByRole("radio")).toHaveCount(1);
      await expect(picker.getByRole("button", { name: "Далее" })).toBeDisabled();
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      await expect(page).toHaveURL(path);
    }
  }
});

test("Перед выходом из конструктора виден кадр без затемнения и фиксации страницы", async ({ page }) => {
  for (const partner of [true, false]) {
    const destination = partner ? "/partner" : "/";
    await page.goto(destination);
    const surface = await page.locator("body").evaluate(body => getComputedStyle(body).backgroundColor);
    await page.getByRole("link", { name: "Создать вещь", exact: true }).first().click();
    await page.getByRole("radio").first().check();
    await page.getByRole("button", { name: "Далее", exact: true }).click();
    await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
    await page.getByRole("button", { name: "Назад", exact: true }).click();
    await expect(page.locator("[data-popup-backdrop]")).toBeVisible();
    const leave = page.getByRole("button", { name: partner ? "В КАБИНЕТ" : "НА ГЛАВНУЮ", exact: true });
    const painted = await leave.evaluate(button => new Promise<boolean>(resolve => {
      (button as HTMLButtonElement).click();
      requestAnimationFrame(() => resolve(
        location.pathname === "/constructor" && !document.querySelector("[data-popup-backdrop]") &&
        getComputedStyle(document.body).position !== "fixed"
      ));
    }));
    expect(painted).toBe(true);
    await expect(page).toHaveURL(destination);
    await expect(page.locator("body")).toHaveCSS("background-color", surface);
    await expect(page.locator("[data-popup-overlay-root]")).toHaveCount(0);
  }
});

test("Полный редактор считает обе стороны и обновляет сумму при удалении", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Создать вещь", exact: true }).first().click();
  await page.getByRole("radio", { name: /Прямое худи/ }).check();
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  const canvas = page.locator("[data-constructor-canvas]");
  await expect(canvas.getByAltText("Прямое худи на молнии")).toHaveAttribute("src", /straight-front\.jpeg$/);
  const summary = page.getByRole("button", { name: /Кастомизация/ });
  const next = page.getByRole("button", { name: "ДАЛЕЕ", exact: true });
  const collapse = page.getByRole("button", { name: "Свернуть панель украшений" });
  const name = page.getByRole("textbox", { name: "Название вещи" });
  await expect(summary).toBeHidden();
  await next.click();
  await expect(summary).toContainText("0 шт.");
  await expect(name).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Опубликовать/i })).toHaveCount(0);
  await expect(page.getByPlaceholder("Комментарий")).toHaveCount(0);
  await collapse.click();
  await page.getByRole("button", { name: /Принт 01/ }).click();
  await page.getByRole("button", { name: "Повернуть изделие вправо" }).click();
  await expect(canvas.getByAltText("Прямое худи на молнии")).toHaveAttribute("src", /straight-back\.jpeg$/);
  await page.getByRole("button", { name: /Принт 02/ }).click();
  await next.click();
  await expect(page.getByRole("button", { name: "СОХРАНИТЬ ЧЕРНОВИК" })).toBeVisible();
  await expect(summary).toContainText(/2 шт\..*440\s*₽/);
  await summary.click();
  const details = page.locator("[data-details-scroller]");
  await expect(details.getByRole("listitem")).toHaveCount(2);
  await expect(details).toContainText(/Спереди.*220\s*₽.*Сзади.*220\s*₽/);
  await expect(page.getByText("4 340 ₽", { exact: true })).toBeVisible();
  await expect(page.locator("[data-gb-constructor] select")).toHaveCount(0);
  await collapse.click();
  await page.getByRole("button", { name: "Удалить украшение" }).click();
  await next.click();
  await expect(summary).toContainText(/1 шт\..*220\s*₽/);
});

test("На невысоком экране поворот и удаление принта остаются доступны", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  for (const [width, height] of [[568, 320], [667, 375], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: /Принт 01/ }).click();
    await page.getByRole("button", { name: "Назад", exact: true }).click({ trial: true, timeout: 3000 });
    await page.getByRole("button", { name: "Удалить украшение" }).click({ timeout: 3000 });
    await page.getByRole("button", { name: "Повернуть изделие влево" }).click({ timeout: 3000 });
    await page.getByRole("button", { name: "Повернуть изделие вправо" }).click({ timeout: 3000 });
  }
});

test("На странице товара остаётся покупательская настройка", async ({ page }) => {
  await page.goto("/product/atelier-collaba");
  await expect(page.getByRole("button", { name: "Добавить надпись" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Купить" })).toBeVisible();
  await expect(page.locator("[data-gb-constructor]")).toHaveCount(0);
});

test("Пример посадки и просмотр спинки работают независимо от выбора основы", async ({ page }) => {
  await page.goto("/?create=1");
  const picker = page.getByRole("dialog", { name: "Выбор основы" });
  const gallery = picker.getByRole("group", { name: "Фото · Оверсайз" });
  const video = picker.locator("video").first();
  await expect(picker.getByRole("button", { name: /Смотреть видео|Приостановить/ })).toHaveCount(0);
  await expect(video).toHaveCSS("opacity", "0");
  await expect.poll(() => picker.locator('img[src$="/oversize.jpg"]').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(video).toHaveJSProperty("paused", true);
  await gallery.getByRole("button", { name: "Следующее фото" }).click();
  await expect(gallery.getByAltText("Вид сзади")).toBeInViewport({ ratio: 0.9 });
  await expect(picker.getByRole("radio", { checked: true })).toHaveCount(0);
  await gallery.getByAltText("Вид сзади").click();
  await expect(picker.getByRole("radio", { name: /оверсайз/ })).toBeChecked();
  await gallery.getByRole("button", { name: "Предыдущее фото" }).click();
  await expect(gallery.getByAltText("Вид спереди")).toBeInViewport({ ratio: 0.9 });
});

test("Перелистывание фотографий не прерывает пример посадки", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?create=1");
  const list = page.getByRole("radiogroup", { name: "Модели" });
  const video = list.locator("video").first();
  const gallery = list.getByRole("group", { name: "Фото · Оверсайз" });
  await expect(video).toHaveCSS("opacity", "1");
  await video.evaluate(clip => clip.addEventListener("pause", () => { clip.dataset.interrupted = "true"; }));
  await gallery.getByRole("button", { name: "Следующее фото" }).click();
  await expect(gallery.getByAltText("Вид сзади")).toBeInViewport({ ratio: 0.9 });
  await gallery.getByRole("button", { name: "Предыдущее фото" }).click();
  await expect(gallery.getByAltText("Вид спереди")).toBeInViewport({ ratio: 0.9 });
  await expect(video).toHaveJSProperty("paused", false);
  await expect(video).not.toHaveAttribute("data-interrupted", "true");
});

test("Через полсекунды после прокрутки играет один ролик, внизу — последний", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  await page.goto("/?create=1");
  const list = page.getByRole("radiogroup", { name: "Модели" });
  const clips = list.locator("video");
  await expect(clips).toHaveCount(3);
  const playing = () => clips.evaluateAll(nodes => nodes.map(node => !(node as HTMLVideoElement).paused));
  const scroll = (position: number) => list.evaluate((element, top) => new Promise<void>(resolve => {
    element.addEventListener("scroll", () => resolve(), { once: true });
    element.scrollTop = top * (element.scrollHeight - element.clientHeight);
  }), position);

  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await expect(clips.first()).toHaveCSS("opacity", "1");
  await expect.poll(playing).toEqual([true, false, false]);
  await scroll(0.25);
  await expect.poll(playing).toEqual([false, false, false]);
  await page.clock.fastForward(300);
  await scroll(0.5);
  await page.clock.fastForward(499);
  expect(await playing()).toEqual([false, false, false]);
  await page.clock.fastForward(1);
  await expect.poll(playing).toEqual([false, true, false]);
  await scroll(1);
  await expect.poll(playing).toEqual([false, false, false]);
  await page.clock.fastForward(500);
  await expect.poll(playing).toEqual([false, false, true]);
});

test("Обучение подсвечивает реальные элементы и открывается повторно", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  const guide = page.getByRole("dialog");
  for (const target of ["size", "prints", "fonts", "customer", "canvas", "measure", "side", "save"]) {
    if (target === "customer") await page.setViewportSize({ width: 568, height: 320 });
    const highlight = guide.locator(`[data-highlight="${target}"]`);
    await expect(highlight).toBeInViewport();
    await expect.poll(async () => {
      const expected = await page.locator(`[data-tour="${target}"]`).boundingBox();
      const actual = await highlight.boundingBox();
      return Boolean(expected && actual && Math.abs(actual.x - expected.x) <= 5 && Math.abs(actual.y - expected.y) <= 5
        && Math.abs(actual.width - expected.width) <= 9 && Math.abs(actual.height - expected.height) <= 9);
    }).toBe(true);
    await guide.getByRole("button", { name: target === "save" ? "Готово" : "Далее" }).click();
  }
  await expect(guide).toHaveCount(0);
  await page.getByRole("button", { name: "Инструкция конструктора" }).click();
  await expect(guide).toContainText("Шаг 1");
  await guide.getByRole("button", { name: "Выбрать размер и цвет" }).click();
  await expect(guide.getByRole("radio", { name: /Черный/ })).toBeChecked();
  await guide.getByRole("button", { name: "M", exact: true }).click();
  await guide.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
  await expect(page.getByRole("button", { name: "Размер: M" })).toBeVisible();
});

test("Линейки перемещаются независимо и сохраняют сантиметры при увеличении", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  const toggle = page.getByRole("button", { name: "Рулетка" });
  await toggle.click();
  const x = page.getByRole("button", { name: "Горизонтальная линейка" });
  const y = page.getByRole("button", { name: "Вертикальная линейка" });
  await expect(x).toBeVisible();
  await expect(y).toBeVisible();
  const previousX = (await x.boundingBox())!;
  const previousY = (await y.boundingBox())!;
  await page.mouse.move(previousX.x + 12, previousX.y + 12);
  await page.mouse.down();
  await page.mouse.move(previousX.x + 54, previousX.y + 82, { steps: 4 });
  await page.mouse.up();
  expect((await x.boundingBox())!.x).toBeCloseTo(previousX.x + 42, 0);
  expect((await x.boundingBox())!.y).toBeCloseTo(previousX.y + 70, 0);
  expect((await y.boundingBox())!.y).toEqual(previousY.y);
  await y.press("ArrowRight");
  expect((await y.boundingBox())!.x).toEqual(previousY.x + 1);
  const initialScale = Number(await x.getAttribute("data-pixels-per-cm"));
  await page.mouse.move(175, 390);
  await page.mouse.wheel(0, -180);
  for (const ruler of [x, y]) {
    await expect.poll(async () => Number(await ruler.getAttribute("data-pixels-per-cm"))).toBeCloseTo(initialScale * 1.1);
  }
  await toggle.click();
  await expect(x).toHaveCount(0);
  await expect(y).toHaveCount(0);
});

test("Шрифты и поле покупателя сохраняются на обеих сторонах только в черновик", async ({ page }) => {
  const id = "13f72193-c8ec-434a-812f-6326b1485976";
  const revision = "4609741e-ece5-4c54-ab29-c657befdc217";
  const requests: ConstructorSave[] = [];
  const item = { id, slug: "test", name: "Тестовый черновик", status: "draft" };
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner: { identityId: "test" } } }));
  await page.route("**/api/partner/constructor", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { revision, item } });
  });
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  const add = page.getByRole("button", { name: "Добавить на изделие" });
  const dialog = page.getByRole("dialog");
  await expect(page.getByRole("button", { name: /Добавить текст ·/ })).toHaveCount(4);
  await expect.poll(() => page.evaluate(async () => {
    await document.fonts.ready;
    return Array.from(document.fonts).filter(font => font.family.includes("GB ") && font.status === "loaded").length;
  })).toBeGreaterThanOrEqual(4);
  await page.getByRole("button", { name: /Добавить текст · Ponomar/ }).click();
  await expect(dialog.getByRole("combobox")).toHaveValue("serif");
  await dialog.getByRole("textbox", { name: "Текст" }).fill("Мастерская");
  await add.click();
  await expect(page.locator("[data-hardware]").getByAltText("Мастерская")).toBeVisible();
  await page.getByRole("button", { name: "Добавить поле для текста покупателя" }).click();
  await dialog.getByLabel("Пример надписи").fill("Анна");
  await dialog.getByLabel("Лимит знаков").fill("49");
  await add.click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Лимит знаков").fill("14");
  await dialog.getByRole("combobox").selectOption("mono");
  await add.click();
  await expect(page.locator("[data-editable=true]")).toHaveCount(1);
  await page.getByRole("button", { name: "Изменить текст" }).click();
  await expect(dialog.getByLabel("Лимит знаков")).toHaveValue("14");
  await dialog.getByLabel("Пример надписи").fill("Арина");
  await dialog.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByRole("button", { name: "Повернуть изделие вправо" }).click();
  await expect(page.getByText("Сзади", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Добавить текст · Inter/ }).click();
  await dialog.getByRole("textbox", { name: "Текст" }).fill("На спине");
  await add.click();
  await page.getByRole("button", { name: "СОХРАНИТЬ ЧЕРНОВИК" }).click();
  await expect(page).toHaveURL(`/partner/items/${id}`);
  expect(requests).toHaveLength(1);
  expect(requests[0].status).toBe("draft");
  const draft = requests[0].draft;
  expect(printIssue(draft)).toBeNull();
  const [fixed, field, back] = draft.customization.decorations;
  expect(fixed.text).toMatchObject({ content: "Мастерская", fontId: "serif" });
  expect(fixed.text?.editable).toBeFalsy();
  expect(field.text).toMatchObject({ content: "Арина", fontId: "mono", editable: true, maxLength: 14 });
  expect(fixed.x).toBeLessThan(field.x);
  expect(back).toMatchObject({ view: "back", text: { content: "На спине", fontId: "inter" } });
  await page.route(`**/api/partner/constructor/${id}`, route => route.fulfill({ json: { item, draft, productId: 6, revision } }));
  await page.goto(`/constructor?mode=partner&item=${id}`);
  await page.getByRole("button", { name: "Повернуть изделие влево" }).click();
  await expect(page.locator("[data-editable=true]").getByAltText("Арина")).toBeVisible();
  item.status = "published";
  await page.reload();
  await expect(page).toHaveURL(`/partner/items/${id}`);
  await expect(page.locator("[data-gb-constructor]")).toHaveCount(0);
});
