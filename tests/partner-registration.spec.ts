import { expect, test, type Page } from "@playwright/test";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

test.use({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
test.skip(!isolated, "Для проверки регистрации нужна отдельная DROPZONE_TEST_DATABASE.");

async function signAgreement(page: Page, action: string) {
  await page.getByRole("button", { name: "К условиям партнёрства" }).click();
  await page.getByRole("checkbox", { name: /Принимаю партнёрскую оферту/ }).click();
  await page.getByRole("checkbox", { name: /Согласен на обработку/ }).click();
  await page.getByRole("button", { name: "Получить код для подписи" }).click();
  await page.getByLabel("Код из шести цифр").fill("246810");
  await page.getByRole("button", { name: action }).click();
}

test("Доступны самозанятость и ИП, дата вводится слева направо и сохраняется в формате ISO", async ({ page }) => {
  const db = openTestDb();
  const account = await fixture(db, page.context());
  try {
    await page.goto("/partner/register?from=profile");
    const proceed = page.getByRole("button", { name: "Продолжить", exact: true });
    await expect(page.getByRole("radio")).toHaveCount(2);
    await expect(proceed).toBeDisabled();
    await page.getByRole("radio", { name: "Самозанятый" }).check();
    await proceed.click();
    await page.getByLabel("Фамилия, имя и отчество", { exact: true }).fill("Ольга Иванова");
    const date = page.getByLabel("Дата рождения");
    await expect(date).toHaveCSS("direction", "ltr");
    await expect(date).toHaveCSS("text-align", /^(left|start)$/);
    await date.pressSequentially("120");
    await expect(date).toHaveValue("12.0");
    await date.pressSequentially("31995");
    await expect(date).toHaveValue("12.03.1995");
    expect(await date.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(10);
    await date.fill("1996-04-15");
    await expect(date).toHaveValue("15.04.1996");

    await page.getByRole("button", { name: "К счёту и чекам" }).click();
    await page.getByRole("button", { name: /Оформить самозанятость/ }).click();
    await page.getByRole("button", { name: "Вернуться к выбору статуса" }).click();
    await expect(page.getByRole("radio")).toHaveCount(2);
    await page.getByRole("radio", { name: "ИП", exact: true }).check();
    await proceed.click();
    await page.getByRole("button", { name: "Продолжить через банк" }).click();
    await expect(date).toHaveValue("15.04.1996");
    await page.getByRole("button", { name: "К реквизитам для выплат" }).click();
    await signAgreement(page, "Подписать договор");
    await expect(page.getByText("Данные партнёра заполнены")).toBeVisible();
    const { partner } = await (await page.request.get("/api/partner/session")).json();
    expect(partner).toMatchObject({ taxStatus: "ip", birthDate: "1996-04-15" });
  } finally {
    db.prepare("DELETE FROM partner_credentials WHERE partner_id=?").run(account.identity);
    account.dispose();
  }
});

test("Прежний статус физлица сохраняется при просмотре, но недоступен для подписания", async ({ page }) => {
  const db = openTestDb();
  const account = await fixture(db, page.context());
  try {
    const data = {
      name: "Анна Иванова", email: account.identity + "@example.test", birthDate: "1995-03-12",
      taxStatus: "person", verificationMethod: "bank", dataConsent: true, offerConsent: true, parentConsent: false,
      selfEmployedVerified: false,
    };
    expect((await page.request.post("/api/partner/activate", { data })).status()).toBe(400);
    db.prepare(`UPDATE partners SET tax_status='person', verification_method='bank',
      offer_accepted_at=CURRENT_TIMESTAMP, data_accepted_at=CURRENT_TIMESTAMP WHERE identity_id=?`).run(account.identity);
    db.prepare("INSERT INTO partner_credentials VALUES(?,?,?,?, 'unused')")
      .run(account.identity, data.email, data.name, data.birthDate);
    const { partner } = await (await page.request.get("/api/partner/session")).json();
    expect(partner).toMatchObject({ profileComplete: true, taxStatus: "person" });
    for (const mode of ["edit", "payout"]) {
      await page.goto("/partner/register?from=profile&" + mode + "=1");
      await expect(page.getByRole("radio")).toHaveCount(2);
      await expect(page.getByRole("button", { name: "Продолжить", exact: true })).toBeDisabled();
    }
    await page.getByRole("radio", { name: "Самозанятый" }).check();
    await page.getByRole("button", { name: "Продолжить", exact: true }).click();
    await expect(page.getByLabel("Дата рождения")).toHaveValue("12.03.1995");
    await expect(page.getByLabel("Фамилия, имя и отчество", { exact: true })).toHaveValue(data.name);
    expect((await page.request.post("/api/partner/details", {
      data: { ...data, signingCode: "246810", expectedOfferAcceptedAt: partner.offerAcceptedAt },
    })).status()).toBe(400);
    await page.getByRole("button", { name: "К счёту и чекам" }).click();
    await page.getByRole("button", { name: /Уже самозанятый/ }).click();
    await page.getByRole("button", { name: "Подключить чеки" }).click();
    await page.getByRole("button", { name: "Подтвердить в демо" }).click();
    await signAgreement(page, "Подписать и сохранить");
    await expect(page.getByText("Изменения сохранены")).toBeVisible();
    const updated = await (await page.request.get("/api/partner/session")).json();
    expect(updated.partner).toMatchObject({ taxStatus: "self", birthDate: data.birthDate, name: data.name });
  } finally {
    db.prepare("DELETE FROM partner_credentials WHERE partner_id=?").run(account.identity);
    account.dispose();
  }
});

test("Проверка ИП показывает ожидание и объясняет несовпадение данных", async ({page}, info) => {
  const account = await fixture(openTestDb(), page.context());
  const message = "Не удалось подтвердить статус ИП: указанные ИНН и ОГРНИП не соответствуют данным в ЕГРИП. Проверьте правильность введённых данных.";
  const gate = Promise.withResolvers<void>();
  let attempts = 0;
  try {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.route("**/api/partner/check-tax", async route => {
      await gate.promise;
      await route.fulfill(++attempts === 1 ? { status: 400, json: { error: message } } : { json: { proof: "test", npd: false } });
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.goto("/partner/register?from=profile");
    await page.getByText("ИП", {exact:true}).tap();
    await button("Продолжить").tap();
    await expect(page.locator('[data-slot="page-bottom-surface"]')).toHaveCSS("background-color","rgb(255, 255, 255)");
    await button("Помощь").tap();
    const dialog = page.getByRole("dialog");
    const support = dialog.getByRole("link", {name:"Связаться с поддержкой"});
    await expect(support).toBeVisible();
    await support.hover();
    await expect(support).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    for (const [name,value] of Object.entries({name:"Иванов Иван",inn:"123456789047",ogrnip:"123456789012345",birthDate:"01011990"})) {
      await page.locator('input[name="'+name+'"]').fill(value);
    }
    await button("Проверить данные ИП").tap();
    await expect(dialog).not.toContainText("Сверим данные ИП");
    await button("Разрешить и проверить").tap();
    await expect(dialog.getByRole("progressbar")).toBeVisible();
    await page.screenshot({path:info.outputPath("pending.png")});
    gate.resolve();
    await expect(dialog).toContainText("Статус не подтверждён");
    await expect(dialog.getByRole("alert")).toHaveText(message);
    await page.screenshot({path:info.outputPath("failed.png")});
    await button("Повторить проверку").tap();
    await button("Разрешить и проверить").tap();
    await expect(dialog).toContainText("Статус подтверждён");
  } finally { gate.resolve(); account.dispose(); }
});
