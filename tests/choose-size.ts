import { expect, type Page } from "@playwright/test";

export async function chooseSize(page: Page, size = "M") {
  await page.getByRole("button", { name: "Размер: —" }).click();
  const fit = page.getByRole("dialog", { name: "Настройка посадки" });
  await expect(fit.getByRole("button", { name: "СОХРАНИТЬ" })).toBeDisabled();
  await expect(fit.getByRole("group", { name: "Размер изделия" }).locator('[aria-pressed=true]')).toHaveCount(0);
  await fit.getByRole("button", { name: size, exact: true }).click();
  await fit.getByRole("button", { name: "СОХРАНИТЬ" }).click();
  await expect(page.getByRole("button", { name: "Размер: " + size })).toBeVisible();
}
