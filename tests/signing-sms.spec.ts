import { test, expect } from "@playwright/test";
import { checkoutStore } from "@/lib/server/checkout-store";
import { signInVerifiedPartner, activatePartner } from "@/lib/server/partners";
import { signingScope, verifyTaxStatus } from "@/lib/server/partner-tax";
import { requestSigningSms, verifySigningCode } from "@/lib/server/partner-email-code";
import { signingPhone } from "@/lib/signing-phone";
import { activationSchema } from "@/lib/server/validation";

test("Подпись по СМС сохраняет оба номера и исключает повторное использование кода", async ({}, info) => {
  const env = process.env;
  const original = global.fetch;
  const previous = global.galinaDropzoneDatabase;
  global.galinaDropzoneDatabase = undefined;
  process.env = { ...env, DROPZONE_DB_PATH: info.outputPath("sms.sqlite"), DROPZONE_PAYOUT_KEY: "24".repeat(32), DROPZONE_EMAIL_CODE_SECRET: "x".repeat(32),
    SMSAERO_EMAIL: "test@example.org", SMSAERO_API_KEY: "test" };
  let code = "";
  global.fetch = async (url, init) => {
    if (String(url).startsWith("https://statusnpd.nalog.ru/")) return Response.json({ status: true });
    expect(String(url)).toBe("https://gate.smsaero.ru/v2/sms/send");
    const body = init?.body as URLSearchParams;
    expect(body.get("number")).toBe("79991234567");
    code = body.get("text")!.match(/\d{6}/)![0];
    return Response.json({ success: true, data: { id: 1 } });
  };
  try {
    const db = checkoutStore();
    const email = "partner@example.org";
    const { partner, token } = signInVerifiedPartner(db, email);
    db.prepare("INSERT INTO checkout_contacts VALUES (?, 'Иван', '+79990000000')").run(partner.identityId);
    const identity = { name: "Иван Иванов", taxStatus: "self" as const, birthDate: "1990-01-01", inn: "123456789012" };
    const { proof } = await verifyTaxStatus(partner, identity);
    const input = { ...identity, email, proof, payoutDetails: { bankBik: "044525104", accountNumber: "40817810300000001020" }, signingPhone: signingPhone("8 (999) 123-45-67"),
      signingConsent: true, offerConsent: true, dataConsent: true };
    expect(() => signingScope(partner, { ...input, vat: "5" })).toThrow(/НПД/);
    const scope = signingScope(partner, input);
    const { challengeId } = await requestSigningSms(email, null, scope, input.signingPhone);
    await expect(requestSigningSms(email, null, scope, input.signingPhone)).rejects.toThrow(/много/);
    const verify = (value: string) => verifySigningCode(challengeId, code, null, value, email);
    expect(() => verify(signingScope(partner, { ...input, signingPhone: "+79991111111" }))).toThrow(/неверный/);
    verify(scope);
    expect(() => verify(scope)).toThrow(/неверный/);
    activatePartner(activationSchema.parse({ ...input, challengeId, signingCode: code }), token);
    expect(db.prepare("SELECT c.phone delivery, s.phone signing FROM checkout_contacts c JOIN partner_signatures s ON c.owner_id=s.partner_id WHERE s.challenge_id=?").get(challengeId))
      .toEqual({ delivery: "+79990000000", signing: "+79991234567" });
  } finally {
    global.fetch = original;
    process.env = env;
    global.galinaDropzoneDatabase = previous;
  }
});

test("ЕГРИП проверяет ФИО, ОГРНИП и прекращение ИП, НПД обязателен только для самозанятых", async ({}, info) => {
  const env = process.env;
  const original = global.fetch;
  const previous = global.galinaDropzoneDatabase;
  global.galinaDropzoneDatabase = undefined;
  process.env = { ...env, DROPZONE_DB_PATH: info.outputPath("tax.sqlite"), DROPZONE_EMAIL_CODE_SECRET: "x".repeat(32) };
  const identity = { name: "Иванов Семён", taxStatus: "ip" as const, birthDate: "1990-01-01",
    inn: "123456789047", ogrnip: "123456789012345" };
  let closed = false;
  let captcha = false;
  global.fetch = async url => {
    if (String(url).startsWith("https://statusnpd.nalog.ru/")) return Response.json({ status: false });
    if (String(url) === "https://egrul.nalog.ru/") return Response.json({ t: "request", captchaRequired: captcha });
    expect(String(url)).toBe("https://egrul.nalog.ru/search-result/request");
    return Response.json({ rows: [{ i: identity.inn, o: identity.ogrnip, n: "ИВАНОВ СЕМЕН ИВАНОВИЧ", e: closed ? "10.10.2020" : null }] });
  };
  try {
    const email = "ip@example.org";
    const { partner } = signInVerifiedPartner(checkoutStore(), email);
    const { proof, npd } = await verifyTaxStatus(partner, identity);
    expect(npd).toBe(false);
    const agreement = { ...identity, email, proof, signingPhone: "+79991234567", offerConsent: true, signingConsent: true, dataConsent: true };
    const input = { ...agreement, payoutDetails: { bankBik: "044525104", accountNumber: "40802810700000001020" } };
    expect(() => signingScope(partner, input)).toThrow(/НДС/);
    expect(signingScope(partner, { ...input, vat: "none" })).not.toBe(signingScope(partner, { ...input, vat: "7" }));
    expect(() => signingScope(partner, { ...agreement, inn: "123456789012" })).toThrow(/ФНС/);
    await expect(verifyTaxStatus(partner, { ...identity, taxStatus: "self", ogrnip: undefined })).rejects.toThrow(/самозанятого/);
    await expect(verifyTaxStatus(partner, { ...identity, name: "Другая Фамилия" })).rejects.toThrow(/фамилию/);
    await expect(verifyTaxStatus(partner, { ...identity, ogrnip: "987654321012345" })).rejects.toThrow("Не удалось подтвердить статус ИП: указанные ИНН и ОГРНИП не соответствуют данным в ЕГРИП. Проверьте правильность введённых данных.");
    closed = true;
    await expect(verifyTaxStatus(partner, identity)).rejects.toThrow(/прекращена/);
    captcha = true;
    await expect(verifyTaxStatus(partner, identity)).rejects.toMatchObject({ status: 503 });
  } finally {
    global.fetch = original;
    process.env = env;
    global.galinaDropzoneDatabase = previous;
  }
});
