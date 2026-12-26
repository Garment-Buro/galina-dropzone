import { chooseSize } from "./choose-size";
import { expect, test } from "@playwright/test";
import { baseURL } from "./account-fixture";
import { stageProductCartHandoff, takeProductCartHandoff } from "../components/commerce/product-cart-handoff";

const product = "/product/atelier-collaba";

test.use({ baseURL });

test("Нижняя панель раскрывается под пальцем, сохраняя низ на месте", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "CDP нужен для непрерывного жеста касанием");
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await page.goto(product);
    await chooseSize(page);
    const handle = page.locator("[data-cart-drag-handle]");
    const details = page.locator("#product-description");
    const buy = page.locator("[data-cart-entry]");
    const box = async (target: typeof handle) => {
      const current = await target.boundingBox();
      if (!current) throw new Error("Элемент панели не отрисован");
      return current;
    };
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const origin = await box(handle);
    const before = await box(buy);
    const x = origin.x + origin.width / 2;
    const y = origin.y + origin.height / 2;
    await touch("touchStart", x, y);
    await touch("touchMove", x, y - 22);
    await expect.poll(async () => (await box(details)).height).toBeGreaterThan(10);
    expect((await box(handle)).y).toBeLessThan(origin.y - 10);
    expect(Math.abs((await box(buy)).y - before.y)).toBeLessThan(3);
    await touch("touchMove", x, y - 49);
    await expect.poll(async () => (await box(details)).height).toBeGreaterThan(25);
    await touch("touchEnd");
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await expect(details).toBeVisible();
    await expect.poll(async () => Math.abs((await box(buy)).y - before.y)).toBeLessThan(3);

    await handle.focus();
    await handle.press("Enter");
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    await expect.poll(async () => (await details.evaluate(el => el.getBoundingClientRect().height))).toBeLessThanOrEqual(1);
    expect(Math.abs((await box(handle)).y - origin.y)).toBeLessThan(3);
  } finally {
    await page.close();
  }
});

test("На широком экране верхней шапки нет, остаток прижат вправо", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(product);
  await expect(page.getByRole("navigation", { name: "Основная навигация" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const remaining = page.getByRole("article").getByText(/осталось|распродан/i);
  await expect(remaining).toBeVisible();
  const inset = await remaining.evaluate(el =>
    Math.abs(el.parentElement!.getBoundingClientRect().right - el.getBoundingClientRect().right));
  expect(inset).toBeLessThan(2);
});

test("Повторный свайп передаёт корзине высоту отпущенной панели", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "CDP нужен для непрерывного жеста касанием");
  test.setTimeout(90_000);
  const mobile = { baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  // Warm the actual intercepted route on the dev server without carrying any
  // cart state into the gesture scenario or spending the gesture timeout on compilation.
  const warm = await browser.newPage(mobile);
  try {
    await warm.goto(product);
    await chooseSize(warm);
    await warm.locator("[data-cart-entry]").tap();
    await expect(warm).toHaveURL(/\/cart/, { timeout: 25_000 });
    await expect(warm.locator("[data-slot='drawer-popup']")).toBeVisible();
  } finally {
    await warm.close();
  }
  const page = await browser.newPage(mobile);
  try {
    await page.goto(product);
    await chooseSize(page);
    const handle = page.locator("[data-cart-drag-handle]");
    const bar = handle.locator("..");
    const details = page.locator("#product-description");
    const buy = page.locator("[data-cart-entry]");
    await handle.tap();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => details.evaluate(el => {
      const expected = Number.parseFloat(getComputedStyle(el).getPropertyValue("--sheet-content-height"));
      return Math.abs(el.getBoundingClientRect().height - expected);
    })).toBeLessThan(2);
    const origin = (await handle.boundingBox())!;
    const bottom = (await buy.boundingBox())!.y;
    const x = origin.x + origin.width / 2;
    const y = origin.y + origin.height / 2;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 52 }] });
    await expect(bar).toHaveAttribute("data-dragging", "true");
    expect((await handle.boundingBox())!.y).toBeLessThan(origin.y - 12);
    expect(Math.abs((await buy.boundingBox())!.y - bottom)).toBeLessThan(3);
    const releaseHeight = (await bar.boundingBox())!.height;
    // The marker is intentionally cleared after the entry animation, so capture
    // it at insertion rather than depending on how quickly the test runner polls.
    let capturedHeight: number | undefined;
    await page.exposeFunction("recordProductCartEntry", (height: number) => { capturedHeight = height; });
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const cart = document.querySelector<HTMLElement>("[data-slot='drawer-popup'][data-product-cart-entry]");
        const height = Number.parseFloat(cart?.style.getPropertyValue("--product-cart-entry-height") ?? "");
        if (!Number.isFinite(height)) return;
        const record = (window as Window & { recordProductCartEntry?: (value: number) => Promise<void> }).recordProductCartEntry;
        if (!record) throw new Error("Не подключена проверка высоты корзины");
        void record(height);
        observer.disconnect();
      });
      observer.observe(document.documentElement, { childList: true, attributes: true, subtree: true });
    });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    await expect(page).toHaveURL(/\/cart/, { timeout: 25_000 });
    await expect(page.locator("[data-slot='drawer-popup']")).toBeVisible();
    await expect.poll(() => capturedHeight === undefined ? Infinity : Math.abs(capturedHeight - releaseHeight), { timeout: 7_000 }).toBeLessThan(3);
    const lines = await page.evaluate(() => JSON.parse(localStorage.getItem("galina-dropzone-cart") ?? "[]"));
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(1);
  } finally {
    await page.close();
  }
});

test("Устаревший жест не передаётся другому открытию корзины", () => {
  let isActive = true;
  let finishes = 0;
  stageProductCartHandoff({ height: 184, isActive: () => isActive, finish: () => { ++finishes; } });
  isActive = false;
  expect(takeProductCartHandoff()).toBeUndefined();
  expect(finishes).toBe(1);

  isActive = true;
  stageProductCartHandoff({ height: 192, isActive: () => isActive, finish: () => { ++finishes; } });
  const entry = takeProductCartHandoff();
  expect(entry?.height).toBe(192);
  expect(takeProductCartHandoff()).toBeUndefined();
  entry?.finish();
  entry?.finish();
  expect(finishes).toBe(2);
});
