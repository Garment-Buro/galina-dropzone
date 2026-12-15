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
  const picker = page.getByRole("dialog", { name: "Выбор основы" });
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
      await expect(picker.getByRole("radio")).toHaveCount(3);
      await expect(picker.getByRole("button", { name: "Далее" })).toBeDisabled();
      await picker.getByRole("radio", { name: /Приталенное/ }).check();
      await picker.getByRole("button", { name: "Сетка" }).click();
      await expect(picker.getByRole("radio", { checked: true })).toBeInViewport();
      const category = picker.getByLabel("Категория основы");
      await expect(category.locator("option")).toHaveText(["Худи", "Зипки", "Футболки", "Лонгсливы"]);
      await category.selectOption({ label: "Зипки" });
      await expect(picker.getByRole("radio")).toHaveCount(0);
      await expect(picker.getByRole("status")).toContainText("пока нет основ");
      await expect(picker.getByRole("button", { name: "Далее" })).toBeDisabled();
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
  const picker = page.getByRole("dialog", { name: "Выбор основы" });
  await picker.getByRole("radio").first().check();
  await picker.getByRole("button", { name: "Далее" }).click();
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
    await page.getByRole("radio").first().check();
    await page.getByRole("button", { name: "Далее", exact: true }).click();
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
  await page.getByRole("radio", { name: /Прямое худи/ }).check();
  await page.getByRole("button", { name: "Далее" }).click();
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

test("На странице товара остаётся покупательская настройка", async ({ page }) => {
  await page.goto("/product/atelier-collaba");
  await expect(page.getByRole("button", { name: "Добавить надпись" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Купить" })).toBeVisible();
  await expect(page.locator("[data-gb-constructor]")).toHaveCount(0);
});

test("Пример посадки и просмотр спинки работают независимо от выбора основы", async ({ page }) => {
  await page.goto("/?create=1");
  await page.getByRole("button", { name: /^Основа/ }).click();
  const picker = page.getByRole("dialog", { name: "Выбор основы" });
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
  await expect(picker.getByRole("radio", { name: /оверсайз/ })).toBeChecked();
  await gallery.getByRole("button", { name: "Фото 1 из 2" }).click();
  await expect(gallery.getByAltText("Вид спереди")).toBeInViewport({ ratio: 0.9 });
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

test.describe("Безопасные зоны конструктора", () => {
  test.use({ hasTouch: true });

  test("Верх совпадает с шапкой при переходе из инструкции к размеру и после каждого закрытия", async ({ page }) => {
    await page.goto("/constructor?mode=partner&productId=6");
    const theme = page.locator('head meta[name="theme-color"]');
    const fit = page.getByRole("dialog", { name: "Настройка посадки" });
    await page.getByRole("button", { name: "Выбрать размер" }).waitFor();
    const originalTheme = await theme.elementHandle();
    await page.evaluate(() => document.documentElement.style.setProperty("--page-top-inset", "47px"));
    const check = async (value: number) => {
      await expect(theme).toHaveAttribute("content", `rgb(${value}, ${value}, ${value})`);
      expect(await theme.evaluate((current, original) => current === original, originalTheme)).toBe(true);
      const pixels = await sharp(await page.screenshot({ scale: "css", clip: { x: 30, y: 42, width: 1, height: 11 } }))
        .removeAlpha().raw().toBuffer();
      for (const channel of [pixels[0], pixels.at(-1)!]) expect(Math.abs(channel - value)).toBeLessThanOrEqual(1);
    };
    await check(117);
    await page.getByRole("button", { name: "Выбрать размер" }).click();
    for (const close of ["Закрыть настройку посадки", "СОХРАНИТЬ"]) {
      if (close === "СОХРАНИТЬ") await page.getByRole("button", { name: /Размер:/ }).click();
      await check(140);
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
    const edge = page.locator('[data-slot="constructor-top-surface"]');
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
    await expect(edge).toHaveCSS("position", "fixed");
    await expect(page.locator('[data-tour="save"]')).toBeInViewport({ ratio: 1 });
    await page.evaluate(async () => {
      const texture = new Image();
      texture.src = "/gb-constructor/constructor_bg.webp";
      await texture.decode();
    });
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
      await expect(edge).toHaveCSS("background-color", "rgb(255, 255, 255)");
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

  test("Инструкция затемняет верх вместе с шапкой и оставляет текстуру снизу", async ({ page }) => {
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
    expect(open.footer.equals(closed.footer)).toBe(true);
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
  const status = page.locator("[data-gb-constructor] [role=status]");
  await expect(status).toBeHidden();
  const actions = page.locator('[data-tour="save"]');
  await expect(actions.getByRole("button", { name: "СОХРАНИТЬ", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Принт 01/ }).click();
  await page.getByRole("button", { name: "Сетка" }).click();
  await expect(status).toContainText(/см × .*см/);
  const checkNotice = () => expect.poll(() => status.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const header = document.querySelector("[data-gb-constructor] header")!.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    return rect.top > header.bottom && [rect.top + 2, rect.bottom - 2].every(y => document.elementFromPoint(x, y) === node);
  })).toBe(true);
  for (const [width, height] of [[390, 844], [568, 320], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await checkNotice();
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

test("Названия шрифтов и «Клиент» появляются и скрываются вместе с подписями принтов", async ({ page }) => {
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
  const rail = page.locator("[data-decoration-scroller]");
  const panel = page.locator("[data-tour-rail]");
  const print = rail.getByText("Принт 01", { exact: true });
  const canvas = page.locator("[data-constructor-canvas]");
  await expect(print).toHaveCSS("opacity", "0");
  const compact = (await panel.boundingBox())!.height;
  await rail.evaluate(row => { row.scrollLeft = 100; });
  await expect(print).toHaveCSS("opacity", "1");
  const full = (await panel.boundingBox())!.height;
  expect(full).toBeGreaterThan(compact);
  await canvas.click({ position: { x: 100, y: 120 } });
  await expect(print).toHaveCSS("opacity", "0");
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  const captions = async (opacity: string) => {
    for (const name of ["Клиент", "Manrope", "Inter", "IBM Plex Mono", "Ponomar"]) {
      await expect(rail.getByText(name, { exact: true })).toHaveCSS("opacity", opacity);
    }
  };
  await captions("0");
  await expect(panel).toHaveCSS("height", compact + "px");
  const box = (await rail.boundingBox())!;
  await page.mouse.move(box.x + 260, box.y + 22);
  await page.mouse.down();
  await page.mouse.move(box.x + 130, box.y + 22, { steps: 8 });
  await page.mouse.up();
  await captions("1");
  await expect(panel).toHaveCSS("height", full + "px");
  await canvas.click({ position: { x: 100, y: 120 } });
  await captions("0");
  await expect(panel).toHaveCSS("height", compact + "px");
  await page.getByRole("button", { name: "Развернуть панель украшений" }).click();
  await captions("1");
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
  await expect(page.locator("[data-gb-constructor] [role=status]")).toContainText(/Сохранено.*см × .*см/);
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
  const dialog = page.getByRole("dialog");
  const add = dialog.getByRole("button", { name: "Сохранить", exact: true });
  const pencil = page.getByRole("button", { name: "Изменить текст" });
  await expect(page.getByRole("button", { name: /Добавить текст ·/ })).toHaveCount(4);
  await expect.poll(() => page.evaluate(async () => {
    await document.fonts.ready;
    return Array.from(document.fonts).filter(font => font.family.includes("GB ") && font.status === "loaded").length;
  })).toBeGreaterThanOrEqual(4);
  await page.getByRole("button", { name: /Добавить текст · Ponomar/ }).click();
  await expect(page.locator("[data-hardware]").getByAltText("Ваш текст")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await pencil.click();
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByLabel("Предпросмотр надписи")).toHaveCount(0);
  await expect(dialog.locator('input[type=color]')).toHaveValue("#ff792e");
  await dialog.getByRole("button", { name: "Красный" }).click();
  await dialog.getByRole("textbox", { name: "Текст" }).fill("Мастерская");
  await add.click();
  await expect(page.locator("[data-hardware]").getByAltText("Мастерская")).toBeVisible();
  await page.getByRole("button", { name: "Добавить поле для текста покупателя" }).click();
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
  await page.getByRole("button", { name: /Добавить текст · Inter/ }).click();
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
