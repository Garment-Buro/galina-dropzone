import { chooseSize } from "./choose-size";
import { expect, test } from "@playwright/test";

test.use({
  baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
  viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false,
});

test("Колесо меняет масштаб над превью, без кнопки лупы", async ({ page }) => {
  await page.goto("/product/atelier-collaba");
  await chooseSize(page);
  const stage = page.locator("[data-zoomed]");
  const preview = stage.getByRole("img").first();
  await expect(preview).toBeVisible();
  const original = (await preview.boundingBox())!.width;
  await expect(page.getByRole("button", { name: /Приблизить вещь|Сбросить масштаб/ })).toHaveCount(0);

  await stage.hover();
  await page.mouse.wheel(0, -300);
  await expect(stage).toHaveAttribute("data-zoomed", "true");
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeGreaterThan(original * 1.2);

  await page.getByRole("button", { name: "Купить", exact: true }).hover();
  await page.mouse.wheel(0, 360);
  await expect(stage).toHaveAttribute("data-zoomed", "true");
  await stage.hover();
  await page.mouse.wheel(0, 360);
  await expect(stage).toHaveAttribute("data-zoomed", "false");
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeCloseTo(original, 1);
});
