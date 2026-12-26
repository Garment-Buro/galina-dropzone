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
      VALUES (?,?,'partner',?,'Новая продажа','Худи','/partner/finance',CURRENT_TIMESTAMP)`).run(partnerId, account.identity, account.order);
    expect((await request.get("/api/customer/notifications")).status()).toBe(401);
    const customer = await (await page.request.get("/api/customer/notifications")).json();
    expect(customer.unreadCount).toBe(1);
    expect((await page.request.post("/api/customer/notifications", { data: { id: partnerId, read: true } })).status()).toBe(404);
    await page.goto("/account");
    await expect(page.getByRole("banner").getByText("Личный кабинет", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Уведомления, непрочитано 1" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Заказ подтверждён")).toBeVisible();
    await dialog.getByRole("button", { name: "Отметить прочитанным" }).click();
    await expect(dialog.getByText("Пока уведомлений нет")).toBeVisible();
    await dialog.getByText("Все уведомления").click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Убрать прочитанные" }).click();
    await expect(page.getByText("Пока уведомлений нет.")).toBeVisible();
    expect((await (await page.request.get("/api/customer/notifications")).json()).notifications).toEqual([]);
    await page.goto("/partner/notifications");
    await expect(page.getByText("Новая продажа")).toBeVisible();
    await page.getByRole("button", { name: "Прочитать все" }).click();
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
