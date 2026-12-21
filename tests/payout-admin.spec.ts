import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { baseURL, fixture, isolated } from "./account-fixture";
import { staffDb } from "@/lib/server/production/auth";
import { sealPayout } from "@/lib/server/payout-crypto";

test.use({ baseURL });
test.skip(!isolated || !process.env.DROPZONE_TEST_PAYOUT_KEY, "Нужны локальная тестовая БД и общий тестовый ключ");

test("Поручение доступно только администратору до подписания в Точке", async ({ page, context, request }) => {
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(isolated).toMatch(/\/(qa|test)[\w-]*\.sqlite$/);
  expect(globalThis.galinaDropzoneDatabase).toBeUndefined();
  const env = process.env;
  process.env = { ...env, DROPZONE_DB_PATH: isolated, DROPZONE_PAYOUT_KEY: env.DROPZONE_TEST_PAYOUT_KEY };
  const db = staffDb();
  const { identity, dispose } = await fixture(db, context);
  const batch = randomUUID(), token = randomUUID(), requestId = "openapi-" + randomUUID();
  const preview = "https://enter.tochka.com/bank/m/payment-preview/" + requestId;
  const profile = { first_name: "Тест", last_name: "Админ", status: "active", stations: ["tech"],
    primary_station: "tech", availability: "available", is_production_admin: true };
  const staff = db.prepare("INSERT INTO staff(profile,root) VALUES(?,1)").run(JSON.stringify(profile)).lastInsertRowid;
  try {
    db.prepare("INSERT INTO staff_session VALUES(?,?,?)").run(
      createHash("sha256").update(token).digest("hex"), staff, Date.now()+60000);
    db.prepare("INSERT INTO partner_credentials VALUES(?,?,'Партнёр Тестовый','1990-01-01','unused')").run(identity,identity+"@example.test");
    db.prepare("INSERT INTO payout_batches(id,cycle,created_at,state,sealed_body) VALUES(?,'2026-12-21',?,'processing','unused')").run(batch,Date.now());
    const transfer = db.prepare(`INSERT INTO payout_transfers(batch_id,partner_id,cycle,amount,last4,status)
      VALUES(?,?,'2026-12-21',2800,'1020','processing')`).run(batch,identity).lastInsertRowid;
    db.prepare("INSERT INTO payout_drafts VALUES(?,?,?,'WaitingForCreate')")
      .run(batch,requestId,sealPayout(["sign",batch,requestId],preview));
    const url = "/api/production/admin/payouts/" + transfer + "/sign";
    expect((await request.get(url,{ maxRedirects:0 })).status()).toBe(401);
    await context.addCookies([{ url: baseURL, name: "dz_workshop", value:token }]);
    await page.goto("/production");
    await page.getByRole("button",{ name: "Выплаты партнёрам",exact:true }).click({timeout:5000});
    const row = page.getByRole("row").filter({hasText:"Партнёр Тестовый"});
    await expect(row).toContainText("На подписи в банке");
    await row.getByRole("button",{name:"К подписи"}).click();
    const modal = page.getByRole("dialog");
    await expect(modal).toContainText("•• 1020");
    await expect(modal.getByRole("link",{name:"Открыть в Точке"})).toHaveAttribute("href",url);
    // Inspect the redirect without visiting the external bank.
    const response = await page.request.get(url,{ maxRedirects:0 });
    expect(response.status()).toBe(302);
    expect(response.headers()).toMatchObject({ location: preview, "referrer-policy":"no-referrer", "cache-control":"private, no-store" });
    db.prepare("UPDATE staff SET root=0 WHERE id=?").run(staff);
    expect((await page.request.get(url,{ maxRedirects:0 })).status()).toBe(403);
    db.prepare("UPDATE staff SET root=1 WHERE id=?").run(staff);
    db.prepare("UPDATE payout_drafts SET bank_status='Created' WHERE batch_id=?").run(batch);
    expect((await page.request.get(url,{ maxRedirects:0 })).status()).toBe(409);
  } finally {
    db.prepare("DELETE FROM staff_session WHERE staff_id=?").run(staff);
    db.prepare("DELETE FROM staff WHERE id=?").run(staff);
    db.prepare("DELETE FROM payout_drafts WHERE batch_id=?").run(batch);
    db.prepare("DELETE FROM payout_transfers WHERE batch_id=?").run(batch);
    db.prepare("DELETE FROM payout_batches WHERE id=?").run(batch);
    db.prepare("DELETE FROM partner_credentials WHERE partner_id=?").run(identity);
    dispose();
    globalThis.galinaDropzoneDatabase=undefined;
    process.env=env;
  }
});
