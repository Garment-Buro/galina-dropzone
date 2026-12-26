import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { baseURL } from "./account-fixture";
import { watchOverlayFrame } from "./overlay-frame";

test.use({ baseURL, viewport: { width: 390, height: 650 }, hasTouch: true, isMobile: true });

// Screenshots include the document, not the native Safari toolbar.
async function edge(page: Page) {
  const shot = await page.screenshot({ scale: "css", clip: { x: 8, y: 0, width: 1, height: 50 } });
  return sharp(shot).removeAlpha().raw().toBuffer();
}

async function checkStorefrontShade(page: Page) {
  // A single backdrop covers the top through the rounded corners, and
  // stops behind the sheet instead of occupying the entire viewport.
  const shade = page.locator('[data-slot="drawer-backdrop"]');
  await expect.poll(() => shade.evaluate(el => {
    const panel = document.querySelector<HTMLElement>('[data-slot="drawer-popup"]')!;
    const bounds = el.getBoundingClientRect();
    const corner = parseFloat(getComputedStyle(panel).borderTopLeftRadius);
    const overlap = bounds.bottom - panel.getBoundingClientRect().top;
    return bounds.top === 0 && bounds.bottom < innerHeight && overlap >= corner;
  })).toBe(true);
}

async function checkDrawer(page: Page, open: () => Promise<void>, swipe = false) {
  const backdrop = page.locator('[data-slot="drawer-backdrop"]');
  const root = page.locator("html");
  const base = await root.evaluate(el => getComputedStyle(el).backgroundColor);
  const position = await page.evaluate(() => scrollY);
  const before = await edge(page);
  const checkFrame = await watchOverlayFrame(page);
  await open();
  await expect(backdrop).toBeVisible();
  await expect(backdrop).toHaveAttribute("data-appearance", "dim");
  await expect(backdrop).toHaveCSS("background-color", "rgba(0, 0, 0, 0.6)");
  await expect(backdrop).toHaveCSS("opacity", "1");
  await expect(root).toHaveCSS("background-color", base);

  // One black backdrop at 60%, including the part above the controls.
  await expect.poll(async () => Math.abs((await edge(page))[0] - before[0] * .4)).toBeLessThan(3);
  await checkStorefrontShade(page);
  const pinned = page.locator("[data-pinned] > #catalog-title");
  if (await pinned.count()) {
    const header = (await pinned.locator("..").boundingBox())!;
    const pixels = await sharp(await page.screenshot({ scale: "css", clip: {
      x: 8, y: header.y, width: 1, height: Math.floor(header.height),
    } })).removeAlpha().raw().toBuffer();
    expect(pixels.every(value => value >= 94 && value <= 100)).toBe(true);
  }
  if (swipe) {
    const bar = (await page.locator('[data-slot="drawer-bar"]').boundingBox())!;
    const x = bar.x + bar.width / 2;
    const y = bar.y + bar.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + (650 - y) * .35, { steps: 8 });
    await checkStorefrontShade(page);
    const halfway = (await edge(page))[0];
    expect(halfway).toBeGreaterThan(before[0] * .4 + 5);
    expect(halfway).toBeLessThan(before[0]);
    await page.mouse.move(x, 645, { steps: 8 });
    await page.mouse.up();
  } else {
    await page.touchscreen.tap(26, 22);
  }
  await expect(backdrop).toHaveCount(0);
  await checkFrame();
  await expect(root).toHaveCSS("background-color", base);
  expect(await page.evaluate(() => scrollY)).toBe(position);
  expect((await edge(page)).equals(before)).toBe(true);
}

test("Главная возвращает фон фото после закрытия панели без прокрутки", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByAltText("Графитовое худи на молнии").evaluate((img: HTMLImageElement) => img.decode());
  await checkDrawer(page, () => page.getByRole("link", { name: "Стать партнёром" }).tap());
});

for (const inset of [0, 47]) {
  test(`Шапка каталога и панель кабинета при верхнем отступе ${inset}px`, async ({ page }) => {
    await page.goto("/");
    const header = page.locator("#catalog-title").locator("..");
    await page.evaluate(top => document.documentElement.style.setProperty("--safe-top", top + "px"), inset);
    await page.evaluate(() => document.fonts.ready);
    const start = await header.evaluate(el => el.getBoundingClientRect().top);
    await page.evaluate(y => window.scrollTo(0, y + 50), start);
    await expect(header).toHaveAttribute("data-pinned", "true");
    const geometry = () => header.evaluate(el => el.getBoundingClientRect().top);
    expect(await geometry()).toBeCloseTo(inset, 0);
    const pixels = await edge(page);
    const rgb = await header.evaluate(el => getComputedStyle(el).backgroundColor.match(/\d+/g)!.map(Number));
    expect(pixels.every((value, i) => value === rgb[i % 3])).toBe(true);
    await checkDrawer(page, () => page.getByRole("button", { name: "Кабинет" }).tap(), inset === 47);
    expect(await geometry()).toBeCloseTo(inset, 0);

    // Reopen on the same document after the sticky header has left the edge.
    await page.evaluate(y => window.scrollTo(0, y - 150), start);
    await expect(header).not.toHaveAttribute("data-pinned", "true");
    expect(await geometry()).toBeCloseTo(150, 0);
    await checkDrawer(page, () => page.getByRole("button", { name: "Кабинет" }).tap());
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(header).not.toHaveAttribute("data-pinned", "true");
    expect(await geometry()).toBeCloseTo(start, 0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await checkDrawer(page, () => page.getByRole("link", { name: "Стать партнёром" }).tap());
  });
}

test("Корзина поверх каталога сохраняет цвет подложки и возвращает шапку", async ({ page }) => {
  await page.goto("/");
  const header = page.locator("#catalog-title").locator("..");
  await header.evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + 50));
  await expect(header).toHaveAttribute("data-pinned", "true");
  async function checkCart() {
    const original = await edge(page);
    const position = await page.evaluate(() => scrollY);
    const checkFrame = await watchOverlayFrame(page);
    await page.getByRole("link", { name: "Корзина" }).tap();
    const backdrop = page.locator('[data-slot="drawer-backdrop"]');
    await expect(backdrop).toHaveCSS("opacity", "1");
    await expect(backdrop).toHaveCSS("backdrop-filter", "none");
    await checkStorefrontShade(page);
    // The cart uses #1117, so the ratio differs from the account drawer.
    const expected = (17 * 7 + original[0] * 8) / 15;
    expect(Math.abs((await edge(page))[0] - expected)).toBeLessThan(3);
    await page.touchscreen.tap(26, 22);
    await expect(backdrop).toHaveCount(0);
    await checkFrame();
    await expect(page).toHaveURL("/");
    expect(await page.evaluate(() => scrollY)).toBe(position);
    expect((await edge(page)).equals(original)).toBe(true);
  }

  await checkCart();
  await expect(header).toHaveAttribute("data-pinned", "true");
  await page.evaluate(() => window.scrollBy(0, -180));
  await expect(header).not.toHaveAttribute("data-pinned", "true");
  await checkCart();
  await expect(header).not.toHaveAttribute("data-pinned", "true");
});
