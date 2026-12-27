import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { baseURL, fixture, isolated, openTestDb } from "./account-fixture";

const sms = process.env.DROPZONE_TEST_SMS_FILE;
test.use({ baseURL, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
test.skip(!isolated || !sms || process.env.DROPZONE_TEST_FAKE_FNS !== "1", "Только изолированный сервер с тестовыми ФНС и СМС");

for (const npd of [false, true]) {
  test(npd ? "ИП на НПД не выбирает НДС" : "ИП подтверждает НДС вместе с договором", async ({ page }) => {
    const db = openTestDb();
    const user = await fixture(db, page.context());
    const button = (name: string) => page.getByRole("button",{name,exact:true});
    try {
      await page.goto("/partner/register?from=profile");
      await page.getByText("ИП", {exact:true}).tap();
      await button("Продолжить").tap();
      const fields = { name:"Иванов Иван", inn:npd ? "123456789012" : "123456789047", ogrnip:"123456789012345", birthDate:"01011990" };
      for (const [key,value] of Object.entries(fields)) await page.locator('input[name="'+key+'"]').fill(value);
      await button("Проверить данные ИП").tap();
      await button("Разрешить и проверить").tap();
      await page.getByRole("dialog").getByRole("button",{name:"К выплатам"}).tap();
      await page.locator('input[name="bankBik"]').fill("044525104");
      await page.locator('input[name="accountNumber"]').fill("40802810700000001020");
      await button("К условиям договора").tap();
      const vat = page.getByRole("combobox",{name:"НДС в твоём вознаграждении"});
      await page.locator('input[name="signingPhone"]').fill(npd ? "+79993334455" : "+79995556677");
      if (npd) await expect(vat).toHaveCount(0);
      else {
        await expect(vat).toHaveValue("");
        await vat.selectOption("review");
        await expect(page.getByText(/Ателье проверит выплату вручную/)).toBeVisible();
        await vat.selectOption("7");
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      for (const item of await page.getByRole("checkbox").all()) await item.click();
      await button("Получить код по СМС").click();
      const code = page.getByLabel("Код из шести цифр");
      await expect(code).toBeVisible();
      await code.fill(readFileSync(sms!, "utf8").trim());
      const response = page.waitForResponse(r => r.url().endsWith("/api/partner/activate"));
      await button("Подписать договор").click();
      expect((await response).status()).toBe(201);
      const saved = db.prepare(`SELECT r.npd, json_extract(r.documents,'$.vat') AS vat
        FROM partner_signature_records r JOIN partner_signatures s USING(challenge_id)
        WHERE s.partner_id=?`).get(user.identity);
      expect(saved).toEqual({npd:Number(npd), vat:npd ? null : "7"});
    } finally {
      db.prepare("DELETE FROM partner_payout_accounts WHERE partner_id=?").run(user.identity);
      db.prepare("DELETE FROM partner_credentials WHERE partner_id=?").run(user.identity);
      user.dispose();
    }
  });
}
