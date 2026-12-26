import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

test.skip(!isolated, "Нужна отдельная локальная база кабинета.");
test.use({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

test("Клиент и партнёр видят отдельные уведомления, удалённое событие не появляется повторно", async ({ page, request }) => {
  const db = openTestDb();
  const account = await fixture(db, page.context());
  const partnerId = randomUUID();
  try {
    db.prepare("INSERT INTO fulfillment_history(order_id,stage) VALUES (?,'confirmed')").run(account.order);
    db.prepare(`INSERT INTO notifications(id,owner_id,audience,source_id,title,detail,href,created_at)
      VALUES (?,?,'partner',?,'Новый заказ','Худи','/partner/finance',CURRENT_TIMESTAMP)`).run(partnerId, account.identity, account.order);
    expect((await request.get("/api/customer/notifications")).status()).toBe(401);
    const customer = await (await page.request.get("/api/customer/notifications")).json();
    expect(customer.unreadCount).toBe(1);
    expect((await page.request.post("/api/customer/notifications", { data: { id: partnerId, read: true } })).status()).toBe(404);
    await page.goto("/account");
    await expect(page.getByRole("banner").getByText("Личный кабинет", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Уведомления, непрочитано 1" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Заказ подтверждён")).toBeVisible();
    await expect(dialog.getByText("Все уведомления")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: /Отметить/ })).toHaveCount(0);
    expect((await (await page.request.get("/api/customer/notifications")).json()).unreadCount).toBe(1);
    const link = dialog.getByRole("link");
    const arrow = await link.locator(":scope > svg").boundingBox();
    const title = await link.locator("strong").boundingBox();
    expect(arrow!.x).toBeGreaterThan(title!.x + title!.width);
    await link.click();
    await expect(page).toHaveURL(baseURL + "/account/orders/" + account.order);
    await expect.poll(async () => (await (await page.request.get("/api/customer/notifications")).json()).unreadCount).toBe(0);
    await page.goto("/account/notifications");
    await page.getByRole("button", { name: "Убрать прочитанные" }).click();
    await expect(page.getByText("Пока уведомлений нет.")).toBeVisible();
    expect((await (await page.request.get("/api/customer/notifications")).json()).notifications).toEqual([]);
    await page.goto("/partner/notifications");
    await expect(page.getByText("Новый заказ")).toBeVisible();
    await expect(page.getByText("Все уведомления прочитаны")).toBeVisible();
    expect((await (await page.request.get("/api/partner/notifications")).json()).unreadCount).toBe(0);
  } finally {
    db.prepare("DELETE FROM fulfillment_history WHERE order_id=?").run(account.order);
    account.dispose();
  }
});

test.describe("Telegram на телефоне", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile Telegram/12.0" });
  test("Цвет панели возвращается после закрытия уведомлений", async ({ page }) => {
    const account = await fixture(openTestDb(), page.context());
    try {
      await page.goto("/account");
      await expect(page.locator("html")).toHaveAttribute("data-telegram-browser", "");
      const theme = page.locator('meta[name="theme-color"]');
      const bell = page.getByRole("button", { name: /^Уведомления/ });
      await expect(bell).toBeVisible();
      const initial = await theme.getAttribute("content");
      await bell.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(theme).not.toHaveAttribute("content", initial!);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(theme).toHaveAttribute("content", initial!);
    } finally { account.dispose(); }
  });
});

test("Уведомления ниже экрана остаются непрочитанными до прокрутки", async ({ page }, info) => {
  const db = openTestDb();
  const account = await fixture(db, page.context());
  try {
    const insert = db.prepare(`INSERT INTO notifications(id,owner_id,audience,source_id,title,detail,href,created_at)
      VALUES (?,?,'customer',?,?,'Доставим заказ в пункт выдачи 18 декабря','/account/orders',CURRENT_TIMESTAMP)`);
    for (let i = 1; i <= 20; i++) insert.run(randomUUID(), account.identity, randomUUID(), "Заказ №" + i + " передан в доставку");
    await page.goto("/account");
    const bell = page.getByRole("button", { name: "Уведомления, непрочитано 20" });
    await expect(bell).toBeVisible();
    await page.route("**/api/customer/notifications", route => route.abort());
    await bell.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("link")).toHaveCount(3);
    await page.screenshot({ path: info.outputPath("preview.png") });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.unroute("**/api/customer/notifications");
    await page.goto("/account/notifications");
    const read = (title: string) => db.prepare("SELECT read_at FROM notifications WHERE owner_id=? AND title=?")
      .get(account.identity, title)?.read_at;
    await expect.poll(() => read("Заказ №20 передан в доставку")).toBeTruthy();
    expect(read("Заказ №1 передан в доставку")).toBeNull();
    const nav = await page.getByRole("navigation", { name: "Разделы кабинета" }).boundingBox();
    const seen = await page.getByRole("link", { name: /передан в доставку/ }).evaluateAll(links =>
      links.filter(link => !link.closest("li")?.hasAttribute("data-unread")).map(link => link.getBoundingClientRect().bottom));
    expect(seen.length).toBeGreaterThan(0);
    expect(Math.max(...seen)).toBeLessThanOrEqual(nav!.y + 24);
    await page.screenshot({ path: info.outputPath("center.png") });
    await page.getByText("Заказ №1 передан в доставку").scrollIntoViewIfNeeded();
    await expect.poll(() => read("Заказ №1 передан в доставку")).toBeTruthy();
  } finally { account.dispose(); }
});

test("При медленном ответе панель открывается сразу с содержимым", async ({ page }) => {
  const account = await fixture(openTestDb(), page.context());
  let release!: () => void;
  const response = new Promise<void>(resolve => { release = resolve; });
  try {
    await page.route("**/api/customer/notifications", async route => {
      await response;
      await route.continue();
    });
    await page.goto("/account");
    const bell = page.getByRole("button", { name: "Уведомления", exact: true });
    await bell.click();
    await expect(bell).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("dialog")).toBeHidden();
    release();
    await expect(page.getByRole("dialog").getByText("Пока уведомлений нет")).toBeVisible();
  } finally {
    release();
    account.dispose();
  }
});
