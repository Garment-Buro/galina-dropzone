import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";
import { watchOverlayFrame } from "./overlay-frame";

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

test.describe("Безопасные зоны профиля", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "no-preference" });

  test("Реквизиты и уведомления не меняют фон страницы и прокрутку", async ({ page }) => {
    const accounts = await mockPartner(page, 1);
    await page.route("**/api/partner/payout-accounts", route => route.fulfill({ json: { accounts } }));
    await page.goto("/partner/profile");
    await expect(page.getByRole("button", { name: "Реквизиты для выплат" })).toBeVisible();
    await page.evaluate(() => document.documentElement.style.setProperty("--safe-top", "47px"));
    const root = page.locator("html");
    const surface = await root.evaluate(el => getComputedStyle(el).backgroundColor);
    const backdrop = page.locator('[data-slot="drawer-backdrop"]');
    const top = () => page.screenshot({ scale: "css", clip: { x: 0, y: 0, width: 390, height: 47 } });
    const original = await top();
    for (const [name, swipe] of [["Реквизиты для выплат", false], ["Уведомления", false], ["Уведомления", true]] as const) {
      const checkFrame = await watchOverlayFrame(page);
      await page.getByRole("button", { name }).tap();
      await expect(backdrop).toBeVisible();
      await expect.poll(async () => (await top()).equals(original)).toBe(false);
      await expect(root).toHaveCSS("background-color", surface);
      await expect(backdrop).toHaveCSS("opacity", "1");
      const exit = await backdrop.evaluateHandle(el => {
        const transitions: string[] = [];
        el.addEventListener("transitionrun", event => {
          if (event instanceof TransitionEvent) transitions.push(event.propertyName);
        });
        return transitions;
      });
      if (swipe) {
        const bar = (await page.locator('[data-slot="drawer-bar"]').boundingBox())!;
        await page.mouse.move(195, bar.y + bar.height / 2);
        await page.mouse.down();
        await page.mouse.move(195, 838, { steps: 12 });
        await page.mouse.up();
      } else {
        await page.touchscreen.tap(20, 45);
      }
      await expect(backdrop).toHaveCount(0);
      if (name === "Уведомления") expect(await exit.jsonValue()).toContain("background-color");
      await exit.dispose();
      await checkFrame();
      await expect(root).toHaveCSS("background-color", surface);
      expect(await page.evaluate(() => scrollY)).toBe(0);
      expect((await top()).equals(original)).toBe(true);
    }
  });
});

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
  const smsFile = process.env.DROPZONE_TEST_SMS_FILE;
  test.skip(!isolated || !smsFile, "Нужны изолированная база кабинета и локальная заглушка СМС.");
  const confirm = async () => {
    const input = page.getByLabel("Код из СМС");
    await expect(input).toBeVisible();
    await input.fill(readFileSync(smsFile!, "utf8"));
    await page.getByRole("button", { name: "Подтвердить", exact: true }).click();
  };
  const db = openTestDb();
  const user = await fixture(db, page.context());
  try {
    db.prepare(`UPDATE partners SET offer_accepted_at=CURRENT_TIMESTAMP, data_accepted_at=CURRENT_TIMESTAMP,
      tax_status='self', self_employed_verified=1 WHERE identity_id=?`).run(user.identity);
    db.prepare(`INSERT INTO partner_credentials (partner_id, email, name, birth_date, password_hash)
      VALUES (?, ?, 'Автор', '1990-10-10', 'disabled:email-code')`).run(user.identity, user.identity + "@example.test");
    db.prepare("INSERT INTO partner_signatures SELECT identity_id,identity_id,?,offer_accepted_at FROM partners WHERE identity_id=?")
      .run("+7999" + randomInt(1000000, 10000000), user.identity);
    db.prepare("INSERT INTO partner_signature_records VALUES(?,0,'self',1,?,'test')").run(user.identity,'{"commission":"sale-minus-unit-cost"}');
    const accountCount = async () => (await (await page.request.get("/api/partner/dashboard")).json()).partner.payoutAccountCount;
    await page.goto("/partner/profile");
    const trigger = page.getByRole("button", { name: "Реквизиты для выплат" });
    await trigger.click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Добавить счёт" }).click();
    await sheet.getByLabel("БИК банка").fill("044525104");
    await sheet.getByLabel("Номер счёта").fill("40817810300000001020");
    await sheet.getByRole("button", { name: "Сохранить" }).click();
    await confirm();
    await expect(sheet.getByText("Счёт •• 1020", { exact: true })).toBeVisible();
    expect(await accountCount()).toBe(1);
    await page.goto("/partner/finance");
    await trigger.click();
    await sheet.getByRole("button", { name: "Удалить счёт •• 1020" }).click();
    db.prepare("UPDATE partner_email_codes SET requested_at=requested_at-60000 WHERE email=?").run("sms:" + user.identity + "@example.test");
    await sheet.getByRole("button", { name: "Удалить", exact: true }).click();
    await confirm();
    await expect(sheet.getByRole("button", { name: "Добавить счёт" })).toBeVisible();
    expect(await accountCount()).toBe(0);
    // A direct POST without an SMS challenge cannot replace a payout account.
    const rejected = await page.request.post("/api/partner/payout-accounts", {
      data: { action: "add", id: crypto.randomUUID(), bankBik: "044525104", accountNumber: "40817810300000001020" },
    });
    expect(rejected.status()).toBe(400);
    expect(await accountCount()).toBe(0);
  } finally {
    db.prepare("DELETE FROM partner_email_codes WHERE email=?").run("sms:" + user.identity + "@example.test");
    db.prepare("DELETE FROM partner_payout_accounts WHERE partner_id=?").run(user.identity);
    db.prepare("DELETE FROM partner_credentials WHERE partner_id=?").run(user.identity);
    user.dispose();
  }
});

test("Старые неполные счета удаляются без нового договора, полные и чужие защищены", async ({ page, browser, request }, info) => {
  test.skip(!isolated, "Нужна отдельная база кабинета");
  const db = openTestDb();
  const user = await fixture(db, page.context());
  const foreign = await browser.newContext({ baseURL });
  const other = await fixture(openTestDb(), foreign);
  const primary = randomUUID(), extra = randomUUID();
  const path = "/api/partner/payout-masks/" + primary;
  try {
    db.prepare(`UPDATE partners SET offer_accepted_at=CURRENT_TIMESTAMP, data_accepted_at=CURRENT_TIMESTAMP,
      tax_status='self', payout_last4='1020' WHERE identity_id=?`).run(user.identity);
    db.prepare(`INSERT INTO partner_credentials (partner_id, email, name, birth_date, password_hash)
      VALUES (?, ?, 'Автор', '1990-10-10', 'disabled:email-code')`).run(user.identity, user.identity + "@example.test");
    const insert = db.prepare("INSERT INTO partner_payout_accounts(id,partner_id,last4,is_primary) VALUES(?,?,?,?)");
    insert.run(primary, user.identity, "1020", 1);
    insert.run(extra, user.identity, "3040", 0);
    expect((await request.delete(path)).status()).toBe(401);
    expect((await foreign.request.delete(path)).status()).toBe(404);
    db.prepare("UPDATE partner_payout_accounts SET sealed='protected' WHERE id=?").run(extra);
    expect((await page.request.delete(path)).status()).toBe(404);
    expect((await page.request.delete("/api/partner/payout-masks/" + extra)).status()).toBe(404);
    db.prepare("UPDATE partner_payout_accounts SET sealed=NULL WHERE id=?").run(extra);
    await page.setViewportSize({ width: 375, height: 812 });
    const trigger = page.getByRole("button", { name: "Реквизиты для выплат" });
    const sheet = page.getByRole("dialog");
    for (const [view, digits] of [["profile", "1020"], ["finance", "3040"]]) {
      await page.goto("/partner/" + view);
      await trigger.click();
      const remove = sheet.getByRole("button", { name: "Удалить счёт •• " + digits });
      await expect(remove).toBeVisible();
      await expect(sheet.getByText(/Введи заново|Подтверди договор/)).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(view + "-accounts.png") });
      await remove.click();
      await sheet.getByRole("button", { name: "Отмена" }).click();
      await remove.click();
      await sheet.getByRole("button", { name: "Удалить", exact: true }).click();
      await expect(sheet.getByRole("heading", { name: "Реквизиты для выплат" })).toBeVisible();
      await expect(remove).toHaveCount(0);
      const partner = (await (await page.request.get("/api/partner/dashboard")).json()).partner;
      expect(partner.payoutLast4).toBe(view === "profile" ? "3040" : null);
      expect(partner.payoutReady).toBe(false);
    }
  } finally {
    db.prepare("DELETE FROM partner_payout_accounts WHERE partner_id=?").run(user.identity);
    db.prepare("DELETE FROM partner_credentials WHERE partner_id=?").run(user.identity);
    other.dispose();
    await foreign.close();
    user.dispose();
  }
});
