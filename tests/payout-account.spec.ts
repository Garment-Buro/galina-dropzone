import { expect, test, type Page } from "@playwright/test";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

test.use({ baseURL, reducedMotion: "reduce" });

async function mockPartner(page: Page, count: number) {
  const accounts = Array.from({ length: count }, (_, index) => ({
    id: String(index), last4: String(1020 + index), primary: index === 0,
  }));
  const partner = {
    identityId: "test-payout", displayName: "Автор", avatarId: "hoodie", email: "author@example.test",
    verifiedEmail: true, profileComplete: true, age: 30,
    payoutLast4: accounts[0]?.last4 ?? null, payoutAccountCount: count,
  };
  await page.route("**/api/partner/session", route => route.fulfill({ json: { partner } }));
  await page.route("**/api/partner/dashboard", route => route.fulfill({ json: {
    partner, items: [], analytics: [], paidOrderCounts: { all: 0, byItem: {} },
    activity: { asOf: "2026-12-15", recent: { week: [], month: [] }, days: { all: [], byItem: {} } },
  } }));
  return accounts;
}

for (const [view, width, count, textSize] of [
  ["profile", 390, 1, "100%"], ["finance", 320, 2, "100%"], ["finance", 1280, 3, "100%"], ["profile", 375, 2, "125%"],
] as const) {
  test(`Реквизиты в ${view}, ширина ${width} — загрузка не меняет высоту панели и строк`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const accounts = await mockPartner(page, count);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/partner/payout-accounts", async route => {
      await pending;
      await route.fulfill({ json: { accounts } });
    });
    await page.goto("/partner/" + view);
    await page.evaluate(size => { document.documentElement.style.fontSize = size; }, textSize);
    const trigger = page.getByRole("button", { name: "Реквизиты для выплат" });
    await trigger.click();
    const sheet = page.getByRole("dialog");
    const sizes = () => sheet.evaluate(node => {
      const rows = [...node.querySelectorAll("li")];
      return {
        height: node.clientHeight,
        rows: rows.map(row => row.offsetHeight),
        overflow: [node, ...rows].some(element => element.scrollWidth > element.clientWidth),
      };
    });
    await expect(sheet.getByRole("status")).toHaveText("Загружаем реквизиты…");
    await expect(sheet.locator('ul[aria-hidden="true"] li')).toHaveCount(count);
    await page.evaluate(() => document.fonts.ready);
    const before = await sizes();
    release();
    expect(before.overflow).toBe(false);
    const add = sheet.getByRole("button", { name: "Добавить счёт" });
    if (count === 3) await expect(sheet.getByRole("button", { name: "Лимит счетов — 3" })).toBeDisabled();
    else await expect(add).toBeVisible();
    await expect(sheet.getByRole("listitem")).toHaveCount(count);
    expect(await sizes()).toEqual(before);
    if (count === 3) await sheet.getByRole("button", { name: /Изменить счёт/ }).first().click();
    else await add.click();
    await sheet.getByRole("button", { name: "К списку счетов" }).click();
    await expect(sheet.getByRole("listitem")).toHaveCount(count);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}

test("Без счёта панель сразу предлагает добавить его без дополнительного запроса", async ({ page }) => {
  await mockPartner(page, 0);
  let requests = 0;
  await page.route("**/api/partner/payout-accounts", route => {
    requests++;
    return route.fulfill({ json: { accounts: [] } });
  });
  await page.goto("/partner/profile");
  await page.getByRole("button", { name: "Реквизиты для выплат" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: "Добавить счёт" })).toBeVisible();
  await expect(sheet.getByRole("status")).toHaveCount(0);
  expect(requests).toBe(0);
});

test("Число строк в профиле обновляется при добавлении и удалении счёта", async ({ page }) => {
  test.skip(!isolated, "Нужна изолированная база кабинета.");
  const db = openTestDb();
  const user = await fixture(db, page.context());
  try {
    db.prepare(`UPDATE partners SET offer_accepted_at=CURRENT_TIMESTAMP, data_accepted_at=CURRENT_TIMESTAMP,
      tax_status='self', self_employed_verified=1 WHERE identity_id=?`).run(user.identity);
    db.prepare(`INSERT INTO partner_credentials (partner_id, email, name, birth_date, password_hash)
      VALUES (?, ?, 'Автор', '1990-10-10', 'disabled:email-code')`).run(user.identity, user.identity + "@example.test");
    const accountCount = async () => (await (await page.request.get("/api/partner/dashboard")).json()).partner.payoutAccountCount;
    await page.goto("/partner/profile");
    const trigger = page.getByRole("button", { name: "Реквизиты для выплат" });
    await trigger.click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Добавить счёт" }).click();
    await sheet.getByLabel("БИК банка").fill("044525104");
    await sheet.getByLabel("Номер счёта").fill("40817810300000001020");
    await sheet.getByRole("button", { name: "Сохранить" }).click();
    await expect(sheet.getByText("Счёт •• 1020", { exact: true })).toBeVisible();
    expect(await accountCount()).toBe(1);
    await page.goto("/partner/finance");
    await trigger.click();
    await sheet.getByRole("button", { name: "Удалить счёт •• 1020" }).click();
    await sheet.getByRole("button", { name: "Удалить", exact: true }).click();
    await expect(sheet.getByRole("button", { name: "Добавить счёт" })).toBeVisible();
    expect(await accountCount()).toBe(0);
  } finally {
    db.prepare("DELETE FROM partner_payout_accounts WHERE partner_id=?").run(user.identity);
    db.prepare("DELETE FROM partner_credentials WHERE partner_id=?").run(user.identity);
    user.dispose();
  }
});
