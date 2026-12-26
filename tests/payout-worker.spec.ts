import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { adminData, payoutSigningLink } from "@/lib/server/production/admin";
import type { Staff } from "@/lib/server/production/auth";
import { checkoutStore } from "@/lib/server/checkout-store";
import { processPayouts } from "@/lib/server/payout-worker";
import { payoutSummary, payoutWindow } from "@/lib/server/payout-ledger";
import { paymentClient, PaymentError, signingUrl, type BankStatus } from "@/lib/server/tochka-payments";
import { openAccount, sealAccount } from "@/lib/server/payout-crypto";
import { signInVerifiedPartner, updatePartnerPayoutAccounts, getPartnerPayoutAccounts } from "@/lib/server/partners";
import { payoutDetailsSchema } from "@/lib/partner-account";
import { signedDocuments } from "@/lib/server/partner-tax";

const monday = Date.parse("2026-12-21T09:00:00Z");
const week = 7 * 86400000;
const bik = "044525104";
const details = { bankBik: bik, accountNumber: "40817810300000001020" };
const env = process.env;
const previous = global.galinaDropzoneDatabase;

test.beforeEach(async ({}, info) => {
  global.galinaDropzoneDatabase = undefined;
  process.env = { ...env, DROPZONE_DB_PATH: info.outputPath("test.sqlite"), DROPZONE_PAYOUT_KEY: "3d".repeat(32) };
});
test.afterEach(() => {
  global.galinaDropzoneDatabase?.close();
  global.galinaDropzoneDatabase = previous;
  process.env = env;
});

function author(type: "ip" | "self" = "self") {
  const db = checkoutStore();
  const email = randomUUID() + "@example.test";
  const { partner, token } = signInVerifiedPartner(db, email);
  const id = partner.identityId;
  db.prepare(`UPDATE partners SET verification_method='fns',tax_status=?,offer_accepted_at='2026-12-01',
    data_accepted_at='2026-12-01',self_employed_verified=1 WHERE identity_id=?`).run(type, id);
  db.prepare("INSERT INTO partner_credentials VALUES(?,?,'Иванов Иван Иванович','1990-01-01','unused')").run(id, email);
  db.prepare("INSERT INTO partner_tax_details VALUES(?,?,?)").run(id,"123456789012",type === "ip" ? "123456789012345" : null);
  db.prepare("INSERT INTO partner_signatures VALUES(?,?,?,'2026-12-01')").run(id, id, "+79990000000");
  db.prepare("INSERT INTO partner_signature_records VALUES(?,0,?,1,?,'digest')").run(id, type, signedDocuments);
  const account = randomUUID();
  updatePartnerPayoutAccounts({ action: "add", id: account, bankBik: bik,
    accountNumber: type === "ip" ? "40802810700000001020" : details.accountNumber }, token);
  return { id, token, account };
}

function sale(owner: string, mode = "live", date = "2026-12-21 08:59:59") {
  const db = checkoutStore();
  const id = randomUUID();
  db.prepare(`INSERT INTO orders(id,request_id,request_body,shopper_id,status,total,checkout,paid_at)
    VALUES(?,?,'{}','customer','paid',10000,?,'2026-12-15 10:00:00')`).run(id,id,JSON.stringify({ mode }));
  db.prepare("INSERT INTO checkout_payments VALUES(?,?,?,'paid','{}',NULL,0,0)").run(id,id,id);
  db.prepare("INSERT INTO order_fulfillment(order_id,stage,delivered_at) VALUES(?,'delivered',?)").run(id,date);
  db.prepare(`INSERT INTO order_items(order_id,model_id,name,image,color,size,inscription,quantity,price,
    partner_id,utm_source,utm_medium,utm_campaign,commission,unit_cost)
    VALUES(?,'m','Худи','','black','M','',2,5000,?,'','','',2800,3600)`).run(id,owner);
  db.prepare("INSERT INTO commissions(order_id,partner_id,amount) VALUES(?,?,2800)").run(id,owner);
  return id;
}

const adminStaff = { role: "admin" } as Staff;
const preview = (id: string) => "https://enter.tochka.com/bank/m/payment-preview/" + id + "?customerCode=1234567ab";
function harness() {
  const bodies: string[] = [];
  const paths: string[] = [];
  const settings = {
    verify: async () => true,
    accountId: "40702810240020002504/044525104",
    bank: paymentClient(async (path, body) => {
      paths.push(path);
      if (body) {
        bodies.push(body);
        const requestId = "openapi-" + bodies.length;
        return { Data: { requestId, redirectURL: preview(requestId) } };
      }
      return { Data: { requestId: path.slice("status/".length), status: "Paid" } };
    }),
  };
  return { settings, bodies, paths };
}

test("Encrypted account CRUD, owner binding, masking, limits and checksum", () => {
  const { id, account, token } = author();
  const db = checkoutStore();
  const sealed = String(db.prepare("SELECT sealed FROM partner_payout_accounts WHERE id=?").get(account)!.sealed);
  expect(openAccount(id, account, sealed)).toEqual(details);
  expect(() => openAccount("other", account, sealed)).toThrow();
  expect(() => openAccount(id, "other", sealed)).toThrow();
  expect(sealAccount(id, account, details)).not.toBe(sealed);
  expect(sealed).not.toContain(details.accountNumber);
  expect(payoutDetailsSchema.safeParse({ ...details, accountNumber: "40817810300000001021" }).success).toBe(false);
  const change = { id: account, action: "edit" as const, bankBik: bik, accountNumber: "40817810600000001021" };
  const saved = updatePartnerPayoutAccounts(change, token);
  expect(JSON.stringify(saved)).not.toContain(change.accountNumber);
  expect(JSON.stringify(saved)).not.toContain(bik);
  expect(saved.partner.payoutLast4).toBe("1021");
  const add = () => updatePartnerPayoutAccounts({ action: "add", id: randomUUID(), ...details }, token);
  add(); add();
  expect(add).toThrow(/до 3/);
  updatePartnerPayoutAccounts({ action: "delete", id: account }, token);
  expect(getPartnerPayoutAccounts(id).filter(a => a.primary)).toHaveLength(1);
  delete process.env.DROPZONE_PAYOUT_KEY;
  expect(add).toThrow(/недоступно/);
  expect(getPartnerPayoutAccounts(id)).toHaveLength(2);
});

test("Monday MSK, concurrent workers, one draft per partner, manual signature, no repeats", async () => {
  const self = author(), ip = author("ip");
  const { settings, bodies, paths } = harness();
  sale(self.id); sale(self.id); sale(ip.id);
  sale(self.id, "demo"); sale(self.id, "sandbox");
  expect(payoutWindow(monday - 1).next).toBe(new Date(monday).toISOString());
  await processPayouts(settings, monday - 1);
  expect(bodies).toHaveLength(0);
  await Promise.all([processPayouts(settings, monday), processPayouts(settings, monday)]);
  expect(paths).toEqual(["for-sign", "for-sign"]);
  const payments = bodies.map(body => JSON.parse(body).Data);
  expect(payments).toContainEqual(expect.objectContaining({ paymentAmount: 5600, codePurpose: "1",
    counterpartyAccountNumber: details.accountNumber, counterpartyName: "Иванов Иван Иванович" }));
  expect(payments).toContainEqual(expect.objectContaining({ paymentAmount: 2800, counterpartyName: "ИП Иванов Иван Иванович" }));
  for (const [i, payment] of payments.entries()) {
    expect(payment).toMatchObject({ bankCode: bik, accountCode: "40702810240020002504", counterpartyINN: "123456789012",
      counterpartyBankBic: bik, paymentDate: "2026-12-21", paymentPriority: "5" });
    expect(payment.paymentPurpose).toContain("по партнёрской оферте (акцепт 01.12.2026). Без НДС. Расчёт на 2026-12-21 [DZ-" + (i + 1) + "]");
    expect(payment.paymentPurpose.length).toBeLessThanOrEqual(210);
    expect(payment.force).toBeUndefined();
    if (payment.paymentAmount === 2800) expect(payment.codePurpose).toBeUndefined();
  }
  expect(payoutSummary(self.id)).toMatchObject({ paid: 0, processing: 0, awaitingSignature: 5600 });
  const admin = adminData(["payouts"], new URLSearchParams("status=awaiting_signature"), adminStaff);
  expect(admin).toMatchObject({ items: [1,2].map(() => expect.objectContaining({ status: "awaiting_signature", can_sign: 1 })) });
  expect(JSON.stringify([admin, payoutSummary(self.id)])).not.toMatch(/openapi-|tochka\.com|408178103/);
  expect(JSON.stringify(checkoutStore().prepare("SELECT * FROM payout_batches").all())).not.toContain(bik);
  expect(JSON.stringify(checkoutStore().prepare("SELECT * FROM payout_drafts").all())).not.toContain("tochka.com");
  expect(payoutSigningLink(1,adminStaff)).toBe(preview("openapi-1"));
  expect(() => payoutSigningLink(1,{ role:"manager" } as Staff)).toThrow(/доступа/);
  await processPayouts(settings, monday + 60000);
  expect(paths.slice(2).sort()).toEqual(["status/openapi-1","status/openapi-2"]);
  expect(() => payoutSigningLink(1,adminStaff)).toThrow(/недоступен/);
  expect(payoutSummary(self.id)?.paid).toBe(5600);
  expect(payoutSummary(ip.id)?.paid).toBe(2800);
  await processPayouts(settings, monday + week);
  expect(bodies).toHaveLength(2);
});

test("An IP payment uses the signed VAT declaration, the Moscow acceptance date and no field 20", async () => {
  const { id } = author("ip");
  const { settings, bodies } = harness();
  const db = checkoutStore();
  db.prepare("UPDATE partners SET offer_accepted_at='2026-12-01 21:00:00' WHERE identity_id=?").run(id);
  db.prepare("UPDATE partner_signatures SET accepted_at='2026-12-01 21:00:00' WHERE partner_id=?").run(id);
  settings.verify = async () => false;
  const cases = [["none", "Без НДС."], ["5", "В т.ч. НДС 5% 133,33 руб."], ["7", "В т.ч. НДС 7% 183,18 руб."],
    ["22", "В т.ч. НДС 22% 504,92 руб."]];
  for (const [index, [rate, text]] of cases.entries()) {
    db.prepare("UPDATE partner_signature_records SET npd=0,documents=json_set(documents,'$.vat',?) WHERE challenge_id=?")
      .run(rate,id);
    sale(id);
    await processPayouts(settings,monday+index*week);
    const { Data } = JSON.parse(bodies[index]);
    expect(Data.paymentPurpose).toContain("(акцепт 02.12.2026). " + text);
    expect(Data.paymentPurpose.length).toBeLessThanOrEqual(210);
    expect(Data.paymentAmount).toBe(2800);
    expect(Data).not.toHaveProperty("codePurpose");
  }
});

test("An IP with missing or ambiguous VAT or changed NPD is held before reservation", async () => {
  const { settings, bodies } = harness();
  const db = checkoutStore();
  for (const choice of ["review", null, "9"]) {
    const { id } = author("ip");
    db.prepare("UPDATE partner_signature_records SET npd=0,documents=json_set(documents,'$.vat',?) WHERE challenge_id=?").run(choice,id);
    sale(id);
  }
  sale(author("ip").id);
  await processPayouts({ ...settings, verify: async () => false }, monday);
  expect(bodies).toHaveLength(0);
  expect(db.prepare("SELECT reason FROM payout_checks ORDER BY reason").all().map(row=>row.reason)).toEqual(["tax","vat","vat","vat"]);
  expect(db.prepare("SELECT * FROM payout_allocations").all()).toHaveLength(0);
  expect(adminData(["payouts"],new URLSearchParams(),adminStaff)).toMatchObject({
    holds: expect.arrayContaining([expect.objectContaining({ reason: expect.stringMatching(/НДС/) })]),
  });
});

test("Delivery just after cutoff waits a week, catch-up uses the actual Moscow payment date", async () => {
  const { id } = author();
  const { settings, bodies } = harness();
  sale(id);
  sale(id, "live", "2026-12-21 09:00:01");
  await processPayouts(settings, monday + 13*3600000);
  expect(JSON.parse(bodies[0]).Data).toMatchObject({ paymentAmount: 2800, paymentDate: "2026-12-22" });
  await processPayouts(settings, monday + week - 1);
  expect(bodies).toHaveLength(1);
  await processPayouts(settings, monday + week);
  expect(JSON.parse(bodies[1]).Data).toMatchObject({ paymentAmount: 2800, paymentDate: "2026-12-28" });
  expect(payoutSummary(id)).toMatchObject({ paid: 2800, awaitingSignature: 2800 });
});

test("A refund started after creation blocks the admin link, even when the page is already open", async () => {
  const { settings } = harness();
  const order = sale(author().id);
  await processPayouts(settings, monday);
  expect(payoutSigningLink(1,adminStaff)).toBeTruthy();
  checkoutStore().prepare("INSERT INTO checkout_refunds VALUES(?,?,NULL,100,'pending',0)").run(randomUUID(),order);
  expect(() => payoutSigningLink(1,adminStaff)).toThrow(/недоступен/);
  expect(adminData(["payouts"],new URLSearchParams(),adminStaff)).toMatchObject({
    items:[expect.objectContaining({ can_sign: 0, note: expect.stringMatching(/Заказ изменился/) })],
  });
});

test("No payout for legacy, unverified, cancelled, refunded, changed or undelivered sales", async () => {
  const db = checkoutStore();
  const { settings, bodies } = harness();
  const { id } = author();
  db.prepare("UPDATE order_fulfillment SET stage='cancelled' WHERE order_id=?").run(sale(id));
  db.prepare("UPDATE order_fulfillment SET stage='shipped' WHERE order_id=?").run(sale(id));
  db.prepare("UPDATE order_items SET unit_cost=NULL WHERE order_id=?").run(sale(id));
  db.prepare("UPDATE order_items SET price=5200 WHERE order_id=?").run(sale(id));
  for (const status of ["pending","succeeded"]) {
    db.prepare("INSERT INTO checkout_refunds VALUES(?,?,NULL,100,?,0)").run(randomUUID(),sale(id),status);
  }
  const old = author();
  sale(old.id);
  db.prepare("UPDATE partner_payout_accounts SET sealed=NULL WHERE partner_id=?").run(old.id);
  const stale = author();
  sale(stale.id);
  db.prepare("UPDATE partner_signature_records SET documents=? WHERE challenge_id=?").run('{"commission":0.1}',stale.id);
  await processPayouts(settings, monday);
  expect(bodies).toHaveLength(0);
  const holds = adminData(["payouts"], new URLSearchParams(), { role: "admin" } as Staff);
  expect(holds).toMatchObject({ holds: expect.arrayContaining([expect.objectContaining({ reason: expect.stringMatching(/реквизиты/) })]) });
  sale(id);
  await processPayouts({ ...settings, verify: async () => false }, monday);
  expect(bodies).toHaveLength(0);
  await processPayouts({ ...settings, verify: async () => {
    db.prepare("UPDATE order_fulfillment SET stage='cancelled'").run();
    return true;
  } }, monday + 3600001);
  expect(bodies).toHaveLength(0);
});

test("Unknown submission stays reserved through a restart and the following week", async () => {
  const { id } = author();
  sale(id);
  const { settings } = harness();
  let posts = 0;
  settings.bank.createForSign = async () => { posts++; throw new Error("timeout"); };
  await processPayouts(settings, monday);
  checkoutStore().close();
  global.galinaDropzoneDatabase = undefined;
  await processPayouts(settings, monday + week);
  expect(posts).toBe(1);
  expect(payoutSummary(id)?.review).toBe(2800);
});

test("Only Paid settles a draft, Created stays pending and rejection never retries", async () => {
  const { settings, bodies } = harness();
  const a = author(), b = author("ip"), c = author();
  sale(a.id); sale(b.id); sale(c.id);
  await processPayouts(settings, monday);
  const rows = checkoutStore().prepare("SELECT partner_id,request_id FROM payout_drafts d JOIN payout_transfers t ON t.batch_id=d.batch_id").all();
  const request = (id: string) => rows.find(r => r.partner_id === id)!.request_id;
  let status: BankStatus = "Created";
  settings.bank.status = async id => id === request(a.id) ? status : id === request(b.id) ? "Rejected" : "Canceled";
  await processPayouts(settings, monday + 60000);
  expect(payoutSummary(a.id)).toMatchObject({ paid: 0, processing: 2800 });
  expect(payoutSummary(b.id)?.review).toBe(2800);
  expect(payoutSummary(c.id)?.review).toBe(2800);
  status = "Paid";
  await processPayouts(settings, monday + week);
  expect(payoutSummary(a.id)?.paid).toBe(2800);
  expect(payoutSummary(b.id)?.paid).toBe(0);
  expect(payoutSummary(c.id)?.paid).toBe(0);
  expect(bodies).toHaveLength(3);
});

test("Bank preview accepts only the expected HTTPS preview, including inside the OAuth wrapper", async () => {
  const id = "openapi-1";
  const wrapper = "https://i.tochka.com/api/v1/auth/oauth/start?path=";
  const link = wrapper + encodeURIComponent(preview(id));
  expect(signingUrl(link, id)).toBe(link);
  for (const bad of [preview("other"), preview(id).replace("https:", "http:"), preview(id).replace("tochka.com", "tochka.com.evil.test"),
    preview(id) + "&next=evil", link + "&path=evil", wrapper + encodeURIComponent("https://evil.test/bank/m/payment-preview/" + id)]) {
    expect(signingUrl(bad, id)).toBeNull();
  }
  const bank = paymentClient(async () => ({ Data: { requestId: id, redirectURL: "https://evil.test" } }));
  expect(await bank.createForSign("{}")).toEqual({ requestId: id, signingUrl: null });
});

test("Invalid source account prevents reservation. Access failures stop the pass", async () => {
  const { settings, bodies } = harness();
  sale(author().id); sale(author().id);
  await expect(processPayouts({ ...settings, accountId: "40702810840020002504/044525104" }, monday)).rejects.toThrow();
  expect(bodies).toHaveLength(0);
  settings.bank.createForSign = async body => { bodies.push(body); throw new PaymentError("access_denied"); };
  await expect(processPayouts(settings, monday)).rejects.toThrow("access_denied");
  expect(bodies).toHaveLength(1);
});

test("A changed account during FNS verification cannot redirect the transfer", async () => {
  const { settings, bodies } = harness();
  const user = author();
  sale(user.id);
  await processPayouts({ ...settings, verify: async () => {
    updatePartnerPayoutAccounts({ action: "edit", id: user.account, bankBik: bik, accountNumber: "40817810600000001021" }, user.token);
    return true;
  } }, monday);
  expect(bodies).toHaveLength(0);
  await processPayouts(settings, monday + 60000);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain("40817810600000001021");
});

test("A status for another request cannot settle the draft", async () => {
  const { settings, bodies } = harness();
  const { id } = author();
  sale(id);
  await processPayouts(settings, monday);
  settings.bank.status = paymentClient(async () => ({ Data: { requestId: "foreign", status: "Paid" } })).status;
  await processPayouts(settings, monday + 60000);
  await processPayouts(settings, monday + week);
  expect(payoutSummary(id)).toMatchObject({ paid: 0, review: 2800 });
  expect(bodies).toHaveLength(1);
});

test("Missing replies to GET retry only the status query", async () => {
  const { settings, bodies } = harness();
  const { id } = author();
  sale(id);
  await processPayouts(settings, monday);
  const status = settings.bank.status;
  settings.bank.status = async () => { throw new Error("offline"); };
  await processPayouts(settings, monday + 60000);
  expect(payoutSummary(id)?.awaitingSignature).toBe(2800);
  expect(() => payoutSigningLink(1,adminStaff)).toThrow(/недоступен/);
  settings.bank.status = status;
  await processPayouts(settings, monday + 120000);
  expect(payoutSummary(id)?.paid).toBe(2800);
  expect(bodies).toHaveLength(1);
});
