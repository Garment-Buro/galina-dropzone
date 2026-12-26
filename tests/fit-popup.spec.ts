import { expect, test } from "@playwright/test";

test.use({
  baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});

for (const [screen, path] of [
  ["Конструктор", "/constructor?mode=partner&productId=6"],
  ["Карточка изделия", "/product/atelier-collaba"],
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
    const standardWidth = modal.getByText("Ширина: 68");
    const standardLength = modal.getByText("Длина: 78");
    await expect(standardWidth).toBeVisible();
    await expect(standardLength).toBeVisible();
    await modal.getByRole("button", { name: "под рост", exact: true }).click();
    await expect(modal.getByText("Соответствуют росту 176 см")).toBeVisible();
    const length = modal.getByRole("slider", { name: "Длина" });
    await expect(length).toHaveValue("78");
    await expect(modal.getByText("Соответствует росту:")).toBeVisible();
    const photo = await modal.getByRole("img").first().boundingBox();
    const overlay = await standardLength.boundingBox();
    expect(overlay!.y + overlay!.height).toBeLessThan(photo!.y + photo!.height);
    const width = modal.getByRole("slider", { name: "Ширина" });
    await length.press("ArrowRight");
    await width.press("ArrowRight");
    await expect(length).toHaveValue("79");
    await expect(width).toHaveValue("81");
    await expect(width.locator("..").getByText("81", { exact: true })).toHaveCount(1);
    await expect(modal.getByText(/Соответствуют росту 178 см/)).toBeVisible();
    await expect(standardWidth).toBeVisible();
    await expect(standardLength).toBeVisible();
    await modal.getByRole("button", { name: "СОХРАНИТЬ" }).click();
    await open.click();
    await expect(length).toHaveValue("79");
    await expect(width).toHaveValue("81");
    await expect(width.locator("..").getByText("81", { exact: true })).toHaveCount(1);
    await expect(standardWidth).toBeVisible();
    await expect(standardLength).toBeVisible();
    await modal.getByRole("button", { name: "L", exact: true }).click();
    await expect(length).toHaveValue("80");
    await expect(length).toHaveAttribute("aria-valuetext", /росту 182 см/);
    await expect(standardWidth).toBeVisible();
    await expect(standardLength).toBeVisible();
    await length.press("Home");
    await expect(length).toHaveAttribute("aria-valuetext", /73 см, соответствует росту 168 см/);
    await length.press("End");
    await expect(length).toHaveAttribute("aria-valuetext", /86 см, соответствует росту 194 см/);
    await modal.getByRole("button", { name: "СБРОСИТЬ" }).click();
    await expect(length).toHaveValue("80");
  });
}

test("Выбор цвета остаётся на карточке изделия, посадка его не меняет", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/product/atelier-collaba");
  const palette = page.getByRole("group", { name: "Цвет ткани" });
  const open = page.getByRole("button", { name: /Размер:/ });
  const modal = page.getByRole("dialog", { name: "Настройка посадки" });
  const colors = modal.getByRole("radiogroup", { name: "Цвет изделия" });
  await open.click();
  await expect(colors).toHaveCount(0);
  await expect(modal.getByRole("button", { name: "СОХРАНИТЬ" })).toBeInViewport({ ratio: 1 });
  await modal.getByRole("button", { name: "Закрыть настройку посадки" }).click();
  await expect(palette.getByRole("radio", { name: "Графит" })).toBeChecked();
  await palette.locator("label").filter({ has: page.getByRole("radio", { name: "Молочный" }) }).click();
  await open.click();
  await modal.getByRole("button", { name: "M", exact: true }).click();
  await modal.getByRole("button", { name: "СОХРАНИТЬ" }).click();
  await expect(palette.getByRole("radio", { name: "Молочный" })).toBeChecked();
});
