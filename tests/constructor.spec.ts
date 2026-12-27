import { chooseSize } from "./choose-size";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import type { ConstructorSave } from "../lib/gb-constructor/snapshot";

test.use({
  baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});

async function dismissOffer(page: Page) {
  // A new partner may see an invitation on entry, an existing one sees their items.
  const later = page.getByRole("button", { name: "Позже" });
  await page.locator("#partner-create-item").waitFor({ state: "visible" });
  if (await later.isVisible()) await later.click();
}

test("Главная и кабинет открывают пустой конструктор, основы выбираются внутри", async ({ page }) => {
  const picker = page.getByRole("region", { name: "Выбор основы" });
  for (const path of ["/", "/partner"]) {
    await page.goto(path);
    if (path === "/partner") await dismissOffer(page);
    const entries = page.getByRole("link", { name: "Создать вещь", exact: true });
    const count = path === "/" ? 2 : 1;
    await expect(entries).toHaveCount(count);
    for (let index = 0; index < count; index++) {
      await entries.nth(index).click();
      await expect(picker).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Заготовка" })).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("[data-constructor-canvas]")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "ДАЛЕЕ", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: /^Основа/ }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.locator("[data-tour-rail]")).toHaveCSS("height", "500px");
      await expect(picker.getByRole("radio")).toHaveCount(3);
      await expect(picker.getByRole("button", { name: "Сетка" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /далее/i })).toHaveCount(0);
      const category = picker.getByLabel("Категория основы");
      await expect(category.locator("option")).toHaveText(["Худи", "Зипки", "Футболки", "Лонгсливы"]);
      await category.selectOption({ label: "Зипки" });
      await expect(picker.getByRole("radio")).toHaveCount(0);
      await expect(picker.getByRole("status")).toContainText("пока нет основ");
      await category.selectOption({ label: "Худи" });
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      await page.getByRole("button", { name: "Назад", exact: true }).click();
      await expect(page).toHaveURL(path);
    }
  }
});

test("Старая ссылка и калькулятор партнёра открывают сцену без основы и сохраняют надпись", async ({ page }) => {
  await page.goto("/partner?create=1");
  await expect(page).toHaveURL("/constructor?mode=partner");
  await expect(page.getByRole("button", { name: /^Основа/ })).toBeVisible();
  await expect(page.locator("[data-constructor-canvas]")).toHaveCount(0);

  await page.goto("/partner?intro=1");
  const calculator = page.getByRole("dialog");
  await calculator.getByLabel("Надпись на худи").fill("Лето");
  await calculator.getByRole("link", { name: "Создать свою вещь" }).click();
  await expect(page).toHaveURL("/constructor?mode=partner&focus=inscription");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /^Основа/ }).click();
  const picker = page.getByRole("region", { name: "Выбор основы" });
  await picker.getByText("Худи оверсайз на молнии").click();
  await expect(page.locator("[data-hardware]").getByAltText("Лето")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Перед выходом из конструктора виден кадр без затемнения и фиксации страницы", async ({ page }) => {
  for (const partner of [true, false]) {
    const destination = partner ? "/partner" : "/";
    await page.goto(destination);
    if (partner) await dismissOffer(page);
    const surface = await page.locator("body").evaluate(body => getComputedStyle(body).backgroundColor);
    await page.getByRole("link", { name: "Создать вещь", exact: true }).first().click();
    await page.getByRole("button", { name: /^Основа/ }).click();
    await page.getByText("Худи оверсайз на молнии", { exact: true }).click();
    await expect(page.getByRole("region", {name:"Выбор основы"})).toHaveCount(0);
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
  await page.getByRole("button", { name: /^Основа/ }).click();
  await page.getByText("Прямое худи на молнии", { exact: true }).click();
  await expect(page.getByRole("button", {name:"ДАЛЕЕ", exact:true})).toBeDisabled();
  await chooseSize(page);
  await page.getByRole("button", { name: "Принты", exact: true }).click();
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
  await expect(page.getByRole("button", { name: "СОХРАНИТЬ", exact: true })).toBeVisible();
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

test("На странице изделия остаётся покупательская настройка", async ({ page }) => {
  await page.goto("/product/atelier-collaba");
  await expect(page.getByRole("group", { name: "Цвет ткани" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Выбрать размер" })).toBeVisible();
  await expect(page.locator("[data-gb-constructor]")).toHaveCount(0);
});

test("Пример посадки и просмотр спинки работают независимо от выбора основы", async ({ page }) => {
  await page.goto("/?create=1");
  await page.getByRole("button", { name: /^Основа/ }).click();
  const picker = page.getByRole("region", { name: "Выбор основы" });
  const gallery = picker.getByRole("group", { name: "Фото · Оверсайз" });
  const video = picker.locator("video").first();
  await expect(picker.getByRole("button", { name: /Смотреть видео|Приостановить/ })).toHaveCount(0);
  await expect(video).toHaveCSS("opacity", "0");
  await expect.poll(() => picker.locator('img[src$="/oversize.jpg"]').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(video).toHaveJSProperty("paused", true);
  await gallery.getByRole("button", { name: "Фото 2 из 2" }).click();
  await expect(gallery.getByAltText("Вид сзади")).toBeInViewport({ ratio: 0.9 });
  await expect(picker.getByRole("radio", { checked: true })).toHaveCount(0);
  await gallery.getByAltText("Вид сзади").click();
  await expect(picker).toHaveCount(0);
  await page.getByRole("button", { name:/^Основа/ }).click();
  await expect(picker.getByRole("radio", { name: /оверсайз/ })).toBeChecked();
  await gallery.getByRole("button", { name: "Фото 1 из 2" }).click();
  await expect(gallery.getByAltText("Вид спереди")).toBeInViewport({ ratio: 0.9 });
});

test("Панель плавно сворачивается после выбора основы и касания за её пределами", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/constructor?mode=partner");
  const panel = page.locator("[data-tour-rail]");
  async function checkCollapse() {
    const motion = await panel.evaluate(element => {
      const transition = element.getAnimations().find(a => a instanceof CSSTransition && a.transitionProperty === "height");
      if (!transition) return null;
      const duration = Number(transition.effect!.getTiming().duration);
      transition.pause();
      const heights = [0, .25, .5, .75, 1].map(t => {
        transition.currentTime = duration * t;
        return element.getBoundingClientRect().height;
      });
      transition.play();
      return { duration, heights };
    });
    expect(motion?.duration).toBeGreaterThanOrEqual(400);
    expect(motion!.duration).toBeLessThan(700);
    const heights = motion!.heights;
    expect(heights.every((h, i) => !i || h < heights[i - 1])).toBe(true);
    expect(heights[3] - heights[4]).toBeLessThan(heights[1] - heights[2]);
    await expect(panel).toHaveCSS("height", "202px");
  }
  await page.getByRole("button", { name: /^Выберите основу/ }).click();
  await expect(panel).toHaveCSS("height", "500px");
  await panel.getByText("Прямое худи на молнии").click();
  await checkCollapse();
  await panel.getByRole("button", { name: /^Основа/ }).click();
  await expect(panel).toHaveCSS("height", "500px");
  await page.mouse.click(100, 160);
  await checkCollapse();
  await panel.getByText("Принты", { exact: true }).click();
  await panel.locator("[data-panel-handle]").click();
  await expect(panel.locator("[data-decoration-scroller]")).toHaveCSS("touch-action", "pan-y");
  await panel.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
  await page.mouse.click(100, 160);
  await checkCollapse();
  await expect(panel.locator("[data-decoration-scroller]")).toHaveCSS("touch-action", "pan-x");
});

test("Основа применяется сразу, после сворачивания видны прежние кнопки и выбранная модель", async ({ page }) => {
  await page.goto("/constructor?mode=partner");
  await page.getByRole("button", { name: /^Выберите основу/ }).click();
  const panel = page.getByRole("region", { name: "Выбор основы" });
  await expect(panel.getByRole("button", { name: "Свернуть выбор основы" }).locator("svg")).toHaveCount(0);
  const modelCard = panel.getByRole("radio", { name: /Прямое худи/ }).locator("..");
  await expect(modelCard).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await panel.getByText("Прямое худи на молнии").click();
  await expect(panel).toBeHidden();
  await page.getByRole("button",{name:/^Основа/}).click();
  await expect(modelCard).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator("[data-camera] > img")).toHaveAttribute("src", /straight-front/);
  const selected = panel.getByRole("radio", { name: /Прямое худи/ });
  await expect(selected).toBeChecked();
  const card = selected.locator("..");
  await expect(card).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await page.locator("[data-panel-handle]").click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Материал/ })).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Цвет/ })).toBeEnabled();
  await page.getByRole("button", { name: /^Основа Прямое/ }).click();
  await expect(card).toBeInViewport({ ratio: 0.9 });
  await panel.getByText("Приталенное худи на молнии").click();
  await expect(page.locator("[data-camera] > img")).toHaveAttribute("src", /slim-front/);
  await page.mouse.click(100, 160);
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Основа Приталенное/ })).toBeVisible();
});

test("Список основ прокручивается независимо, свайп за ручку сворачивает даже пустую сцену", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/constructor?mode=partner");
  await page.getByRole("button", { name: /^Основа/ }).click();
  const list = page.getByRole("radiogroup", { name: "Модели" });
  await expect(list.getByText("Худи оверсайз на молнии")).toBeInViewport({ ratio: 0.95 });
  await list.evaluate(node => { node.scrollTop = node.scrollHeight; });
  await expect(list.getByText("Приталенное худи на молнии")).toBeInViewport();
  const handle = (await page.locator("[data-panel-handle]").boundingBox())!;
  await page.mouse.move(handle.x + 20, handle.y + 6);
  await page.mouse.down();
  await page.mouse.move(handle.x + 20, handle.y + 76, { steps: 6 });
  await page.mouse.up();
  await expect(list).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Основа/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Цвет/ })).toBeDisabled();
});

test("Цвет и материал выбираются в ленте с учётом остатков и доступного размера", async ({ page }) => {
  await page.route("**/api/constructor/catalog", async route => {
    const response = await route.fetch();
    const catalog = await response.json();
    const model = catalog.products[0];
    const variant = model.variants[0];
    model.variants.push(
      { ...variant, id: 7001, size: "M", color: "Синий", color_hex: "#123456" },
      { ...variant, id: 7002, color: "Красный", stock_quantity: 0 },
    );
    model.materials.push(
      { id: 7001, color: "Синий", name: "Хлопок", description: "" },
      { id: 7002, color: "Синий", name: "Футер", description: "Плотный" },
    );
    await route.fulfill({ response, json: catalog });
  });
  await page.goto("/constructor?mode=partner");
  await page.getByRole("button", { name: /^Основа/ }).click();
  await page.getByText("Худи оверсайз на молнии", { exact: true }).click();
  await expect(page.getByRole("region", {name:"Выбор основы"})).toHaveCount(0);
  await page.getByRole("button", { name: /^Цвет/ }).click();
  const colors = page.getByRole("group", { name: "Выбор цвета" });
  await expect(colors.getByRole("button", { pressed: true })).toHaveCSS("width", "50px");
  await expect(colors.locator("[data-decoration-scroller]")).toHaveCSS("column-gap", "15px");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(colors.getByRole("button", { name: /Красный/ })).toBeDisabled();
  await colors.getByRole("button", { name: /Синий/ }).click();
  await expect(page.getByRole("button", { name: "Размер: —" })).toBeVisible();
  await colors.getByRole("button", { name: "К параметрам заготовки" }).click();
  await expect(page.getByRole("button", { name: /^Цвет Синий/ })).toBeVisible();
  await page.getByRole("button", { name: /^Материал/ }).click();
  const fabric = page.getByRole("button", { name: /Футер/ });
  await expect(fabric).toHaveCSS("width", "50px");
  await fabric.click();
  await expect(fabric).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-panel-handle]").click();
  await expect(fabric).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-panel-handle]").click();
  await page.getByRole("button", { name: "К параметрам заготовки" }).click();
  await expect(page.getByRole("button", { name: /^Материал Футер/ })).toBeVisible();
});

test("Перелистывание фотографий не прерывает пример посадки", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?create=1");
  await page.getByRole("button", { name: /^Основа/ }).click();
  const list = page.getByRole("radiogroup", { name: "Модели" });
  const video = list.locator("video").first();
  const gallery = list.getByRole("group", { name: "Фото · Оверсайз" });
  await expect(video).toHaveCSS("opacity", "1");
  await video.evaluate(clip => clip.addEventListener("pause", () => { clip.dataset.interrupted = "true"; }));
  await gallery.getByRole("button", { name: "Фото 2 из 2" }).click();
  await expect(gallery.getByAltText("Вид сзади")).toBeInViewport({ ratio: 0.9 });
  await gallery.getByRole("button", { name: "Фото 1 из 2" }).click();
  await expect(gallery.getByAltText("Вид спереди")).toBeInViewport({ ratio: 0.9 });
  await expect(video).toHaveJSProperty("paused", false);
  await expect(video).not.toHaveAttribute("data-interrupted", "true");
});

test("Через полсекунды после прокрутки играет один ролик, внизу — последний", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  await page.goto("/?create=1");
  await page.getByRole("button", { name: /^Основа/ }).click();
  const list = page.getByRole("radiogroup", { name: "Модели" });
  const clips = list.locator("video");
  await expect(clips).toHaveCount(3);
  const playing = () => clips.evaluateAll(nodes => nodes.map(node => !(node as HTMLVideoElement).paused));
  const scroll = (position: number) => list.evaluate((element, top) => new Promise<void>(resolve => {
    element.addEventListener("scroll", () => resolve(), { once: true });
    element.scrollTop = top * (element.scrollHeight - element.clientHeight);
  }), position);

  // Let the panel finish expanding before freezing the preview delay.
  await expect(clips.first()).toHaveCSS("opacity", "1");
  await page.clock.pauseAt(new Date(Date.now() + 1000));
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

test.describe("Безопасные зоны конструктора", () => {
  test.use({ hasTouch: true });

  for (const mode of ["partner", "customer"]) {
    test(`Закрытие окна без размера оставляет оформление заблокированным · ${mode}`, async ({ page }) => {
      await page.goto("/constructor?productId=6" + (mode === "partner" ? "&mode=partner" : ""));
      await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
      const next = page.getByRole("button", { name: "ДАЛЕЕ", exact: true });
      const save = page.getByRole("button", { name: "СОХРАНИТЬ", exact: true });
      await page.getByRole("button", { name: "Размер: —" }).click();
      await page.getByRole("button", { name: "Закрыть настройку посадки" }).click();
      await expect(next).toBeDisabled();
      await expect(save).toBeDisabled();
      await chooseSize(page);
      await expect(next).toBeEnabled();
      await expect(save).toBeEnabled();
    });
  }

  test("Верх совпадает с шапкой при переходе из инструкции к размеру и после каждого закрытия", async ({ page }) => {
    await page.goto("/constructor?mode=partner&productId=6");
    const theme = page.locator('head meta[name="theme-color"]');
    const fit = page.getByRole("dialog", { name: "Настройка посадки" });
    await page.getByRole("button", { name: "Выбрать размер" }).waitFor();
    await page.evaluate(() => document.documentElement.style.setProperty("--page-top-inset", "47px"));
    const check = async (value: number) => {
      await expect(theme).toHaveCount(0);
      const pixels = await sharp(await page.screenshot({ scale: "css", clip: { x: 30, y: 42, width: 1, height: 11 } }))
        .removeAlpha().raw().toBuffer();
      for (const channel of [pixels[0], pixels.at(-1)!]) expect(Math.abs(channel - value)).toBeLessThanOrEqual(1);
    };
    await check(117);
    await page.getByRole("button", { name: "Выбрать размер" }).click();
    for (const close of ["Закрыть настройку посадки", "СОХРАНИТЬ"]) {
      if (close === "СОХРАНИТЬ") await page.getByRole("button", { name: /Размер:/ }).click();
      await check(140);
      if (close === "СОХРАНИТЬ") await fit.getByRole("button", {name:"M",exact:true}).click();
      await fit.getByRole("button", { name: close, exact: true }).click();
      await expect(fit).toHaveCount(0);
      await check(255);
    }
    await page.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Вход по почте" })).toBeVisible();
    await check(102);
    // Model iOS scrolling the focused field above the software keyboard.
    await page.getByRole("dialog", { name: "Вход по почте" }).locator("input").first().focus();
    expect(await page.evaluate(() => {
      window.scrollTo(0, 90);
      return scrollY;
    })).toBe(90);
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-slot="drawer-backdrop"]')).toHaveCount(0);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await check(255);
  });

  test("Текстура за нижней панелью и белый верх восстанавливаются с первого закрытия", async ({ page }) => {
    await page.goto("/constructor?mode=partner&productId=6");
    await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).tap();
    const size = page.getByRole("button", { name: /Размер:/ });
    const close = page.getByRole("button", { name: "Закрыть настройку посадки" });
    const { width, height } = page.viewportSize()!;
    // Expanded Safari toolbars can leave both CSS safe-area insets at zero.
    // Capture the document below the visual viewport as well as the visible edge.
    const capture = async () => {
      const frame = sharp(await page.screenshot({ scale: "css", fullPage: true })).removeAlpha();
      expect((await frame.metadata()).height).toBeGreaterThanOrEqual(height + 120);
      const top = await frame.clone().extract({ left: 0, top: 0, width, height: 2 }).raw().toBuffer();
      const bottom = await frame.extract({ left: 0, top: height + 24, width, height: 80 }).raw().toBuffer();
      return { top, bottom };
    };
    await expect(page.locator('[data-tour="save"]')).toBeInViewport({ ratio: 1 });
    const initial = await capture();
    expect(initial.top.every(value => value === 255)).toBe(true);
    expect(initial.bottom.some(value => value < 210)).toBe(true);
    expect(initial.bottom.some(value => value > 210)).toBe(true);
    for (let attempt = 0; attempt < 2; attempt++) {
      await size.tap();
      await expect(close).toBeVisible();
      const open = await capture();
      expect(open.bottom.every(value => value < 150)).toBe(true);
      await close.tap();
      await expect(close).toHaveCount(0);
      await expect(page.locator("html")).toHaveCSS("background-color", "rgb(255, 255, 255)");
      const closed = await capture();
      expect(closed.top.equals(initial.top)).toBe(true);
      expect(closed.bottom.equals(initial.bottom)).toBe(true);
      expect(await page.evaluate(() => scrollY)).toBe(0);
    }

    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--page-left-inset", "47px");
      document.documentElement.style.setProperty("--page-right-inset", "47px");
    });
    await expect.poll(() => size.evaluate(button => button.getBoundingClientRect().right)).toBeLessThanOrEqual(844 - 47);
    const landscape = sharp(await page.screenshot({ scale: "css" })).removeAlpha();
    for (const left of [2, 841]) {
      const strip = await landscape.clone().extract({ left, top: 0, width: 1, height: 16 }).raw().toBuffer();
      expect(strip.every(value => value === 255)).toBe(true);
    }
  });

  test("Инструкция затемняет оба края, включая текстуру под адресной строкой", async ({ page }) => {
    await page.goto("/constructor?mode=partner&productId=6");
    const guide = page.getByRole("dialog");
    await expect(guide.locator('[data-highlight="size"]')).toBeVisible();
    const { width, height } = page.viewportSize()!;
    const top = 47;
    const bottom = 34;
    await page.evaluate(({ top, bottom }) => {
      const style = document.documentElement.style;
      style.setProperty("--page-top-inset", `${top}px`);
      style.setProperty("--constructor-bottom-inset", `${bottom}px`);
      style.setProperty("--page-left-inset", "12px");
      style.setProperty("--page-right-inset", "12px");
    }, { top, bottom });
    await expect(page.locator('[data-slot="page-bottom-surface"]')).toBeHidden();
    await expect(guide).toHaveCSS("height", `${height - top - bottom}px`);
    await expect.poll(async () => {
      const button = await page.locator('[data-tour="size"]').boundingBox();
      const highlight = await guide.locator('[data-highlight="size"]').boundingBox();
      return button && highlight && Math.abs(highlight.y - button.y + 4);
    }).toBeLessThan(1);

    const capture = async () => {
      const frame = sharp(await page.screenshot({ scale: "css" })).removeAlpha();
      const pixel = (y: number) => frame.clone().extract({ left: 30, top: y, width: 1, height: 1 }).raw().toBuffer();
      return {
        status: await pixel(top - 5),
        header: await pixel(top + 5),
        footer: await frame.extract({ left: 0, top: height - bottom, width, height: bottom }).raw().toBuffer(),
      };
    };
    const open = await capture();
    expect(open.status).toEqual(open.header);
    expect(open.status[0]).toBeLessThan(200);
    await guide.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
    await expect(guide).toHaveCount(0);
    const closed = await capture();
    expect(closed.status).toEqual(Buffer.from([255, 255, 255]));
    // The full 34px toolbar strip must receive the same 54% shade as the header.
    const maxError = open.footer.reduce((max, value, i) =>
      Math.max(max, Math.abs(value - closed.footer[i] * .46)), 0);
    expect(maxError).toBeLessThan(2);
  });
});

test("Фон обеих сторон худи прозрачен и не зависит от режима наложения на холсте", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  // An isolated canvas reproduces the separate compositing layer on mobile.
  await page.addStyleTag({ content: '[data-constructor-canvas] { isolation: isolate; background: rgb(96, 182, 170) !important; }' });
  const image = page.locator("[data-constructor-canvas] [data-camera] > img");
  for (const side of ["front", "back"]) {
    if (side === "back") await page.getByRole("button", { name: "Повернуть изделие вправо" }).click();
    await expect(image).toHaveAttribute("src", new RegExp(side + "\\.jpeg$"));
    await image.evaluate((img: HTMLImageElement) => img.decode());
    const frame = sharp(await image.screenshot({ scale: "css" })).removeAlpha();
    const { width, height } = await frame.metadata();
    const pixel = (left: number, top: number) => frame.clone().extract({ left, top, width: 1, height: 1 }).raw().toBuffer();
    expect(await pixel(Math.round(width * .12), Math.round(height * .2))).toEqual(Buffer.from([96, 182, 170]));
    expect((await pixel(Math.round(width * .4), Math.round(height * .5)))[0]).toBeLessThan(80);
  }
});

test("Обучение подсвечивает реальные элементы и открывается повторно", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  const guide = page.getByRole("dialog");
  for (const target of ["size", "prints", "fonts", "customer", "canvas", "measure", "side", "save"]) {
    if (target === "customer") await page.setViewportSize({ width: 568, height: 320 });
    const highlight = guide.locator(`[data-highlight="${target}"]`);
    await expect(highlight).toBeInViewport();
    if (target === "canvas") {
      await expect(guide).toContainText("Сначала коснитесь украшения");
      await expect(page.locator("[data-print-zone]")).toHaveCount(0);
    }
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
  await guide.getByRole("button", { name: "Выбрать размер" }).click();
  await expect(guide.getByRole("radio")).toHaveCount(0);
  await guide.getByRole("button", { name: "M", exact: true }).click();
  await guide.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
  await expect(page.getByRole("button", { name: "Размер: M" })).toBeVisible();
});

test("Сообщения находятся под шапкой, подписи по центру своих половин панели", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  await chooseSize(page);
  const status = page.locator("[data-gb-constructor] [role=status]:not([aria-label])");
  const size = page.getByRole("status", { name: "Размер выбранного элемента" });
  await expect(status).toBeHidden();
  const actions = page.locator('[data-tour="save"]');
  await expect(actions.getByRole("button", { name: "СОХРАНИТЬ", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Принт 01/ }).click();
  await page.getByRole("button", { name: "Сетка" }).click();
  await expect(size).toContainText(/см × .*см/);
  const checkNotice = () => expect.poll(() => status.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const header = document.querySelector("[data-gb-constructor] header")!.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    return rect.top > header.bottom && [rect.top + 2, rect.bottom - 2].every(y => document.elementFromPoint(x, y) === node);
  })).toBe(true);
  for (const [width, height] of [[390, 844], [568, 320], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => size.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const header = document.querySelector("[data-gb-constructor] header")!.getBoundingClientRect();
      const toggle = document.querySelector('[data-tour="measure"]')!.getBoundingClientRect();
      return rect.top > header.bottom && rect.right < toggle.left && getComputedStyle(node).pointerEvents === "none";
    })).toBe(true);
    await expect.poll(() => actions.evaluate(bar => {
      const [save, line, next] = bar.children;
      const text = (button: Element) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        return range.getBoundingClientRect();
      };
      const divider = line.getBoundingClientRect();
      const center = (rect: DOMRect) => rect.left + rect.width / 2;
      const bounds = bar.getBoundingClientRect();
      return Math.abs(center(divider) - center(bounds)) < 1 &&
        Math.abs(center(text(save)) - (bounds.left + divider.left) / 2) < 1 &&
        Math.abs(center(text(next)) - (divider.right + bounds.right) / 2) < 1;
    })).toBe(true);
  }
  await page.locator('[data-gb-constructor] input[type=file]').setInputFiles({
    name: "empty.png", mimeType: "image/png", buffer: Buffer.alloc(0),
  });
  await expect(status).toContainText("Выберите JPEG");
  await checkNotice();
  await page.getByRole("button", { name: "Развернуть панель украшений" }).click();
  await expect(actions.getByRole("button")).toHaveCount(2);
  await actions.getByRole("button", { name: "ДАЛЕЕ" }).click();
  await expect(page.getByRole("heading", { name: "Настройки публикации" })).toBeVisible();
  await expect(page.locator("[data-tour-rail]")).toHaveCount(0);
});

test("Прокручиваются только принты и шрифты, кнопки загрузки и цвета остаются слева", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  const rail = page.locator("[data-decoration-scroller]");
  const panel = page.locator("[data-tour-rail]");
  async function checkPinned(name: string) {
    const button = name === "Изменить цвет текста" ? panel.getByLabel(name) : panel.getByRole("button", { name, exact: true });
    const x = (await button.boundingBox())!.x;
    const first = rail.getByRole("button").first();
    const before = (await first.boundingBox())!.x;
    await rail.evaluate(row => { row.scrollLeft = row.scrollWidth; });
    await expect.poll(async () => (await first.boundingBox())!.x).toBeLessThan(before - 10);
    await expect(button).toBeInViewport({ ratio: 0.95 });
    expect((await button.boundingBox())!.x).toBeCloseTo(x, 1);
  }
  const print = rail.getByText("Принт 01", { exact: true });
  await expect(print).toHaveCSS("opacity", "0");
  const compact = (await panel.boundingBox())!.height;
  await checkPinned("Загрузить свое украшение");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Загрузить свое украшение" }).click();
  expect((await chooser).isMultiple()).toBe(true);
  await expect(print).toHaveCSS("opacity", "1");
  expect((await panel.boundingBox())!.height).toBeGreaterThan(compact);
  await page.locator("[data-panel-handle]").click();
  await expect(rail).toHaveCSS("touch-action", "pan-y");
  expect(await rail.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollWidth <= el.clientWidth && el.scrollTop > 0;
  })).toBe(true);
  await page.locator("[data-panel-handle]").click();
  await page.locator("[data-constructor-canvas]").click({ position: { x: 90, y: 120 } });
  await expect(print).toHaveCSS("opacity", "0");
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await page.getByRole("button", { name: "Добавить текст", exact: true }).click();
  await checkPinned("Изменить цвет текста");
  const color = page.getByLabel("Изменить цвет текста");
  await color.fill("#acde42");
  await expect(color).toHaveValue("#acde42");
  await rail.getByRole("button", { name: "Ponomar" }).click();
  await expect(rail.getByRole("button", { name: "Ponomar" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-hardware-uid]")).toHaveCount(1);
});

test.describe("Редактирование надписей касанием", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("Касание выделяет текст из другой вкладки, двойное открывает редактор, фон возвращает кнопки", async ({ page }) => {
    await page.goto("/constructor?mode=partner&productId=6");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Закрыть инструкцию конструктора").tap();
    await button("Текст").tap();
    const client = button("Поле для клиентов");
    const add = button("Добавить текст");
    const field = (await client.boundingBox())!;
    const text = (await add.boundingBox())!;
    expect(field.width).toBeCloseTo(text.width, 0);
    expect(field.x).toBeLessThan(text.x);
    await expect(button("Manrope")).toHaveCount(0);
    await client.tap();
    const block = page.locator("[data-editable=true]");
    await expect(block.getByAltText("Ваш текст")).toBeVisible();
    await expect(button("Изменить текст")).toBeHidden();
    await expect(button("Manrope")).toHaveAttribute("aria-pressed", "true");
    await button("Inter").tap();
    await expect(button("Inter")).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("Изменить цвет текста").fill("#3045ff");
    await page.touchscreen.tap(72, 140);
    await expect(client).toBeVisible();
    await expect(add).toBeVisible();
    await expect(page.getByLabel("Изменить цвет текста")).toHaveCount(0);
    await button("Принты").tap();
    await block.tap();
    await expect(button("Текст")).toHaveAttribute("aria-pressed", "true");
    await expect(button("Inter")).toHaveAttribute("aria-pressed", "true");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveCount(0);
    await page.touchscreen.tap(72, 140);
    await block.tap();
    await block.tap();
    const example = dialog.getByLabel("Пример надписи");
    await expect(example).toBeFocused();
    await example.fill("Мария");
    await dialog.getByRole("button", {name: "Сохранить"}).tap();
    await expect(block.getByAltText("Мария")).toBeVisible();
    await expect(page.getByLabel("Изменить цвет текста")).toHaveValue("#3045ff");
    await page.getByLabel("Изменить цвет текста").fill("#ffffff");
    await button("Удалить украшение").tap();
    await expect(add).toBeVisible();
    await add.tap();
    const fixed = page.locator("[data-hardware-uid]");
    await fixed.tap();
    await fixed.tap();
    await expect(dialog.getByRole("textbox")).toBeFocused();
    await dialog.getByRole("textbox").fill("Привет");
    await dialog.getByRole("button", {name: "Сохранить"}).tap();
    await expect(fixed.getByAltText("Привет")).toBeVisible();
  });
});

test("Гость после входа остаётся на макете и повторно сохраняет ту же вещь", async ({ page }) => {
  const id = "13f72193-c8ec-434a-812f-6326b1485976";
  const requests: ConstructorSave[] = [];
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner: null } }));
  await page.route("**/api/partner/email-code/request", route => route.fulfill({
    json: { challengeId: id, resendAt: new Date(Date.now() + 60_000).toISOString() },
  }));
  await page.route("**/api/partner/email-code/verify", route => route.fulfill({ json: { account: { email: "pilot@example.test" } } }));
  await page.route("**/api/partner/constructor", route => {
    const request = route.request().postDataJSON();
    requests.push(request);
    return route.fulfill({ json: { item: { id, name: "Худи", status: "draft" }, revision: request.requestId } });
  });
  await page.goto("/");
  await page.goto("/constructor?productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  await chooseSize(page);
  await page.getByRole("button", { name: /Принт 01/ }).click();
  await page.getByRole("button", { name: "Сетка" }).click();
  const save = page.getByRole("button", { name: "СОХРАНИТЬ", exact: true });
  await save.click();
  await page.getByLabel("Электронная почта").fill("pilot@example.test");
  await page.getByRole("button", { name: "Получить код" }).click();
  await page.getByLabel("Код из письма", { exact: true }).fill("123456");
  await expect(page).toHaveURL(`/constructor?mode=partner&item=${id}`);
  const card = page.getByRole("button", { name: "К карточке" });
  await expect(card).toBeVisible();
  await expect(page.getByText("Черновик сохранён.", { exact: false })).toBeVisible();
  await expect(page.getByRole("status", { name: "Размер выбранного элемента" })).toContainText(/см × .*см/);
  await expect(page.locator("[data-constructor-canvas]").getByAltText("Принт 01")).toBeVisible();
  await page.getByRole("button", { name: /Принт 02/ }).click();
  await expect(card).toBeHidden();
  await save.click();
  await expect(card).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({ itemId: id, previousRevision: requests[0].requestId });
  expect(requests[1].draft.customization.decorations).toHaveLength(2);
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(page.locator('head meta[name="theme-color"]')).toHaveCount(0);
});

test("Шрифты и поле покупателя сохраняются на обеих сторонах только в черновик", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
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
  await chooseSize(page);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const add = dialog.getByRole("button", { name: "Сохранить", exact: true });
  const pencil = page.getByRole("button", { name: "Изменить текст" });
  await expect(page.getByRole("button", { name: "Manrope" })).toHaveCount(0);
  await page.getByRole("button", { name: "Добавить текст", exact: true }).click();
  await expect(page.getByRole("button", { name: "Manrope" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(async () => {
    await document.fonts.ready;
    return Array.from(document.fonts).filter(font => font.family.includes("GB ") && font.status === "loaded").length;
  })).toBeGreaterThanOrEqual(4);
  await page.getByRole("button", { name: "Ponomar" }).click();
  await expect(page.getByRole("button", { name: "Ponomar" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Изменить цвет текста").fill("#b62929");
  await expect(page.locator("[data-hardware]").getByAltText("Ваш текст")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await pencil.click();
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByLabel("Предпросмотр надписи")).toHaveCount(0);
  await expect(dialog.locator('input[type=color]')).toHaveCount(0);
  await dialog.getByRole("textbox", { name: "Текст" }).fill("Мастерская");
  await add.click();
  await expect(page.locator("[data-hardware]").getByAltText("Мастерская")).toBeVisible();
  await page.locator("[data-constructor-canvas]").click({ position: { x: 90, y: 120 } });
  await page.getByRole("button", { name: "Поле для клиентов" }).click();
  await expect(page.locator("[data-editable=true]").getByAltText("Ваш текст")).toBeVisible();
  await pencil.click();
  await dialog.getByLabel("Пример надписи").fill("Анна");
  await dialog.getByLabel("Лимит знаков").fill("49");
  await add.click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Лимит знаков").fill("14");
  await add.click();
  await expect(page.locator("[data-editable=true]")).toHaveCount(1);
  await page.getByRole("button", { name: "Изменить текст" }).click();
  await expect(dialog.getByLabel("Лимит знаков")).toHaveValue("14");
  await dialog.getByLabel("Пример надписи").fill("Арина");
  await dialog.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByRole("button", { name: "Повернуть изделие вправо" }).click();
  await expect(page.getByText("Сзади", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Добавить текст", exact: true }).click();
  await page.getByRole("button", { name: "Inter", exact: true }).click();
  await pencil.click();
  await dialog.getByRole("textbox", { name: "Текст" }).fill("На спине");
  await add.click();
  await page.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
  await expect(page.getByText("Черновик сохранён.", { exact: false })).toBeVisible();
  await expect(page).toHaveURL(`/constructor?mode=partner&item=${id}`);
  await expect(page.locator("[data-hardware]").getByAltText("На спине")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0].status).toBe("draft");
  const draft = requests[0].draft;
  const [fixed, field, back] = draft.customization.decorations;
  expect(fixed.text).toMatchObject({ content: "Мастерская", fontId: "serif", color: "#b62929" });
  expect(fixed.text?.editable).toBeFalsy();
  expect(field.text).toMatchObject({ content: "Арина", fontId: "manrope", editable: true, maxLength: 14, color: "#ff792e" });
  expect(fixed.x).toBeLessThan(field.x);
  expect(back).toMatchObject({ view: "back", text: { content: "На спине", fontId: "inter" } });
  await page.route(`**/api/partner/constructor/${id}`, route => route.fulfill({ json: { item, draft, productId: 6, revision } }));
  await page.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
  expect(requests).toHaveLength(1);
  await page.getByRole("button", { name: "Повернуть изделие влево" }).click();
  await page.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
  expect(requests).toHaveLength(1);
  await page.getByRole("button", { name: "Принты", exact: true }).click();
  await page.getByRole("button", { name: /Принт 01/ }).click();
  await expect(page.getByText("Черновик сохранён.", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
  await expect(page.getByText("Черновик сохранён.", { exact: false })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({ itemId: id, previousRevision: revision, draft: { activeView: "front" } });
  expect(requests[1].requestId).not.toBe(requests[0].requestId);
  await page.reload();
  await page.getByRole("button", { name: "Повернуть изделие влево" }).click();
  await expect(page.locator("[data-editable=true]").getByAltText("Арина")).toBeVisible();
  await page.getByRole("button", { name: "СОХРАНИТЬ", exact: true }).click();
  expect(requests).toHaveLength(2);
  item.status = "published";
  await page.reload();
  await expect(page).toHaveURL(`/partner/items/${id}`);
  await expect(page.locator("[data-gb-constructor]")).toHaveCount(0);
});


test("Гость возвращается к макету с настройками и видит чистый предпросмотр после увеличения", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  await chooseSize(page);
  await page.getByRole("button", { name: /Принт 01/ }).click();
  await page.mouse.move(110, 230);
  await page.mouse.wheel(0, -720);
  const next = page.getByRole("button", { name: "ДАЛЕЕ", exact: true });
  await next.click();
  const panel = page.locator("[data-publication]");
  await expect(page.locator("[data-camera] > img")).toBeInViewport({ ratio: .99 });
  await expect(page.getByRole("button", { name: "Удалить украшение", includeHidden: true })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Опубликовать" })).toBeDisabled();
  await panel.getByRole("button", { name: /^Название/ }).click();
  await panel.getByRole("textbox").fill("Лето");
  await panel.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await panel.getByRole("button", { name: "К макету" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await next.click();
  await expect(panel.getByRole("button", { name: /Название · Лето/ })).toBeVisible();
  await panel.getByRole("button", { name: "Детали" }).click();
  await expect(panel).toContainText("Принт 01");
  await panel.getByRole("button", { name: "К настройкам" }).first().click();
  await panel.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByLabel("Электронная почта")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("dropzone:garment-buro-draft")!).publication.name)).toBe("Лето");
});
