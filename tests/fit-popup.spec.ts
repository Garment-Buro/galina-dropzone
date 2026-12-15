import { expect, test } from "@playwright/test";

test.use({
  baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});

for (const [screen, path] of [
  ["Конструктор", "/constructor?mode=partner&productId=6"],
  ["Карточка товара", "/product/atelier-collaba"],
]) {
  test(`${screen} показывает мерки с фото независимо от индивидуальной посадки`, async ({ page }) => {
    await page.goto(path);
    if (path.startsWith("/constructor")) {
      await page.getByRole("button", { name: "Закрыть инструкцию конструктора" }).click();
    }
    const open = page.getByRole("button", { name: /Размер:/ });
    const modal = page.getByRole("dialog", { name: "Настройка посадки" });
    await open.click();
    await modal.getByRole("button", { name: /^M\*?$/ }).click();
    await expect(modal.getByText("Соответствуют размеру M")).toBeVisible();
    const standardWidth = modal.getByText("Ширина изделия 68 см");
    const standardLength = modal.getByText("Длина изделия 78 см");
    await expect(standardWidth).toBeVisible();
    await expect(standardLength).toBeVisible();
    await modal.getByRole("button", { name: "под рост", exact: true }).click();
    await expect(modal.getByText("Пожелание по рукавам для выбранного роста")).toBeVisible();
    const height = modal.getByRole("slider", { name: "Рост, см" });
    const width = modal.getByRole("slider", { name: "Ширина" });
    await height.press("ArrowRight");
    await width.press("ArrowRight");
    await expect(height).toHaveValue("177");
    await expect(width).toHaveValue("81");
    await expect(modal.getByText(/под рост 177 см/)).toBeVisible();
    await expect(standardWidth).toBeVisible();
    await expect(standardLength).toBeVisible();
    await modal.getByRole("button", { name: "СОХРАНИТЬ" }).click();
    await open.click();
    await expect(height).toHaveValue("177");
    await expect(width).toHaveValue("81");
    await expect(standardWidth).toBeVisible();
    await expect(standardLength).toBeVisible();
    await modal.getByRole("button", { name: "L", exact: true }).click();
    await expect(modal.getByText("Ширина изделия 70 см")).toBeVisible();
    await expect(modal.getByText("Длина изделия 80 см")).toBeVisible();
  });
}

test("Выбор цвета остаётся на карточке товара, посадка его не меняет", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/product/atelier-collaba");
  await page.getByRole("button", { name: "Цвет", exact: true }).click();
  const palette = page.getByRole("group", { name: "Цвет ткани" });
  const open = page.getByRole("button", { name: /Размер:/ });
  const modal = page.getByRole("dialog", { name: "Настройка посадки" });
  const colors = modal.getByRole("radiogroup", { name: "Цвет товара" });
  await open.click();
  await expect(colors).toHaveCount(0);
  await expect(modal.getByRole("button", { name: "СОХРАНИТЬ" })).toBeInViewport({ ratio: 1 });
  await modal.getByRole("button", { name: "Закрыть настройку посадки" }).click();
  await expect(palette.getByRole("radio", { name: "Графит" })).toBeChecked();
  await palette.locator("label").filter({ has: page.getByRole("radio", { name: "Молочный" }) }).click();
  await open.click();
  await modal.getByRole("button", { name: "СОХРАНИТЬ" }).click();
  await expect(palette.getByRole("radio", { name: "Молочный" })).toBeChecked();
});
