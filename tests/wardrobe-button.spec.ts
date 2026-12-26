import { chooseSize } from "./choose-size";
import { expect, test, type Page } from "@playwright/test";

const product = "/product/atelier-collaba";
const configurations = "**/api/customer/configurations";
const savedId = "30d6cfdd-852d-4231-a6d2-539ebf596ce7";
const customer = { email: "wardrobe@example.test", displayName: "Покупатель", avatarId: "hoodie", businessProfile: false };

test.use({
  baseURL: process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000",
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
});

async function openProduct(page: Page) {
  await page.route("**/api/customer", route => route.fulfill({ json: { customer } }));
  const ready = page.waitForResponse(response => response.url().endsWith("/api/customer/configurations"));
  await page.goto(product);
  await ready;
  await chooseSize(page);
  return {
    add: page.getByRole("button", { name: "Сохранить в мой шкаф", exact: true }),
    remove: page.getByRole("button", { name: "Убрать из моего шкафа", exact: true }),
    open: page.getByRole("button", { name: "Открыть мой шкаф", exact: true }),
    buy: page.getByRole("button", { name: "Купить", exact: true }),
  };
}

test("Закладка меняется после ответа, временно открывает шкаф и не блокирует покупку", async ({ page }) => {
  const post = Promise.withResolvers<void>();
  const deletion = Promise.withResolvers<void>();
  let attempts = 0;
  await page.route(configurations, async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { configurations: [] } });
    if (++attempts === 1) return route.fulfill({ status: 409, json: { error: "Не удалось сохранить вещь" } });
    await post.promise;
    return route.fulfill({ json: { configuration: { id: savedId, selection: route.request().postDataJSON().selection } } });
  });
  await page.route(configurations + "/" + savedId, async route => {
    await deletion.promise;
    return route.fulfill({ status: 409, json: { error: "Не удалось убрать вещь" } });
  });
  const { add, remove, open, buy } = await openProduct(page);
  await add.click();
  await expect(page.getByText("Не удалось сохранить вещь")).toBeVisible();
  await expect(add.locator("svg")).toHaveAttribute("fill", "none");
  await add.click();
  await expect(add).toHaveAttribute("aria-busy", "true");
  await expect(add.locator("svg")).toHaveAttribute("fill", "none");
  await expect(add.locator("[data-slot=button-loading-indicator]")).toHaveCount(0);
  await expect(buy).toBeEnabled();
  await add.evaluate(button => (button as HTMLButtonElement).click());
  expect(attempts).toBe(2);
  post.resolve();
  await expect(remove.locator("svg")).toHaveAttribute("fill", "currentColor");
  await expect(open).toBeVisible();
  await expect(open.locator("svg")).toHaveAttribute("viewBox", "0 0 20 20");
  await expect(open.locator("span")).toHaveCSS("animation-name", /bounce/);
  await expect(remove.locator("svg")).toHaveAttribute("fill", "currentColor");
  await expect(remove.locator("span")).toHaveCSS("animation-name", /bounce/);
  await remove.click();
  await expect(remove).toHaveAttribute("aria-busy", "true");
  await expect(remove.locator("[data-slot=button-loading-indicator]")).toHaveCount(0);
  await expect(buy).toBeEnabled();
  deletion.resolve();
  await expect(page.getByText("Не удалось убрать вещь")).toBeVisible();
  await expect(remove.locator("svg")).toHaveAttribute("fill", "currentColor");
});

test("Поздний ответ не показывает шкаф для другого размера", async ({ page }) => {
  const post = Promise.withResolvers<void>();
  await page.route(configurations, async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { configurations: [] } });
    await post.promise;
    return route.fulfill({ json: { configuration: { id: savedId, selection: route.request().postDataJSON().selection } } });
  });
  const { add, remove, open } = await openProduct(page);
  async function selectSize(size: string) {
    await page.getByRole("button", { name: /Размер:/ }).first().click();
    const modal = page.getByRole("dialog", { name: "Настройка посадки" });
    await modal.getByRole("button", { name: size, exact: true }).click();
    await modal.getByRole("button", { name: "СОХРАНИТЬ" }).click();
    await expect(modal).toBeHidden();
  }
  await add.click();
  await expect(add).toHaveAttribute("aria-busy", "true");
  await selectSize("L");
  post.resolve();
  await expect(add).toBeEnabled();
  await expect(add.locator("svg")).toHaveAttribute("fill", "none");
  await selectSize("M");
  await expect(remove).toBeVisible();
  await expect(remove.locator("span")).toHaveAttribute("data-swapping", "false");
  await expect(open).toHaveCount(0);
});

test("Уменьшение движения отключает анимацию, но не подтверждение шкафа", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const saved = Promise.withResolvers<void>();
  const deleted = Promise.withResolvers<void>();
  await page.route(configurations, async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { configurations: [] } });
    await saved.promise;
    return route.fulfill({ json: { configuration: { id: savedId } } });
  });
  await page.route(configurations + "/" + savedId, async route => {
    await deleted.promise;
    return route.fulfill({ json: {} });
  });

  const { add, remove, open, buy } = await openProduct(page);
  await add.click();
  await expect(add).toHaveAttribute("aria-busy", "true");
  saved.resolve();
  await expect(open.locator("span")).toHaveCSS("animation-name", "none");
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(remove.locator("svg")).toHaveAttribute("fill", "currentColor");
  await expect(buy).toBeEnabled();
  deleted.resolve();
  await expect(add.locator("svg")).toHaveAttribute("fill", "none");
});
