import { createHmac, timingSafeEqual } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { PartnerAgreement, PartnerProfile, PartnerTaxIdentity } from "@/lib/contracts";
import { partnerVatOptions } from "@/lib/contracts";
import { partnerAge, partnerToday, payoutAccountIssue } from "@/lib/partner-account";
import { documents } from "@/lib/partner-documents";
import { database, transaction } from "./db";
import { RequestError } from "./errors";
import { partnerEmailCodeSecret } from "./partner-email";

const unavailable = "Не удалось получить ответ ФНС. Попробуй ещё раз позже.";
const registryResult = z.object({
  rows: z.array(z.object({
    i: z.string(), o: z.string(), n: z.string(), e: z.string().nullish(),
  })),
});

async function lookup(url: string, signal: AbortSignal, body?: string | URLSearchParams) {
  const response = await fetch(url, {
    signal, cache: "no-store", redirect: "error", method: body ? "POST" : "GET", body,
    headers: typeof body === "string" ? { "Content-Type": "application/json" } : undefined,
  });
  if (response.status === 422) throw new RequestError("Проверь 12 цифр ИНН.");
  if (!response.ok) throw new RequestError(unavailable, 503);
  return response.json();
}

function normalizedName(name: string) {
  return name.trim().toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ");
}

async function checkBusiness(input: PartnerTaxIdentity, signal: AbortSignal) {
  const base = "https://egrul.nalog.ru/";
  const search = await lookup(base, signal, new URLSearchParams({ query: input.inn }));
  if (!search?.t || typeof search.t !== "string" || search.captchaRequired) throw new RequestError(unavailable, 503);
  for (let attempt = 0; attempt < 6; attempt++) {
    await delay(500, undefined, { signal });
    const data = await lookup(base + "search-result/" + encodeURIComponent(search.t), signal);
    if (data.status === "wait") continue;
    const { rows } = registryResult.parse(data);
    const business = rows.find(row => row.i === input.inn && row.o === input.ogrnip);
    if (!business) throw new RequestError("Не удалось подтвердить статус ИП: указанные ИНН и ОГРНИП не соответствуют данным в ЕГРИП. Проверьте правильность введённых данных.");
    if (business.e) throw new RequestError("Статус ИП не подтверждён. Регистрация прекращена.");
    const registered = normalizedName(business.n).replace(/^(индивидуальный предприниматель|ип) /, "");
    const entered = normalizedName(input.name);
    if (registered !== entered && !(entered.split(" ").length === 2 && registered.startsWith(entered + " "))) {
      throw new RequestError("Данные не совпадают. Проверь фамилию и имя по ЕГРИП.");
    }
    return;
  }
  throw new RequestError(unavailable, 503);
}

function checkAge(input: PartnerTaxIdentity) {
  const age = partnerAge(input.birthDate);
  if (age < 14) throw new RequestError("Регистрация доступна с 14 лет.");
  if (age < 18) throw new RequestError("Нужна отдельная проверка документов.");
}

// Bind the lookup to the authenticated partner and the exact form, without storing unsigned drafts.
function proofDigest(id: string, input: PartnerTaxIdentity, stamp: string) {
  return createHmac("sha256", partnerEmailCodeSecret())
    .update(JSON.stringify(["partner-fns", id, input.taxStatus, input.inn, input.ogrnip, input.name, input.birthDate, stamp]))
    .digest("hex");
}

const agreementCopy = {
  offer: documents.offer, signing: documents.signing, data: documents.data, commission: "sale-minus-unit-cost", payoutDays: 7,
};
export const signedDocuments = JSON.stringify(agreementCopy);

// The VAT declaration is part of the SMS-confirmed snapshot. A tax lookup
// establishes NPD status but cannot tell us an ordinary entrepreneur's VAT rate.
export function agreementDocuments(input: PartnerAgreement, npd: boolean) {
  if (input.taxStatus === "ip" && !npd) {
    if (!input.vat || !partnerVatOptions.includes(input.vat)) throw new RequestError("Укажи НДС по своим услугам.");
    return JSON.stringify({ ...agreementCopy, vat: input.vat });
  }
  if (input.vat !== undefined) throw new RequestError("Для НПД ставка НДС не указывается.");
  return signedDocuments;
}

function limitTaxChecks(id: string) {
  transaction(db => {
    const now = Date.now();
    db.prepare("DELETE FROM partner_tax_attempts WHERE requested_at <= ?").run(now - 600000);
    const count = db.prepare("SELECT COUNT(*) AS n FROM partner_tax_attempts WHERE partner_id = ?").get(id);
    if (Number(count?.n) >= 10) throw new RequestError("Слишком много проверок. Повтори через 10 минут.", 429);
    db.prepare("INSERT INTO partner_tax_attempts VALUES (?, ?)").run(id, now);
  });
}

export async function verifyTaxStatus(partner: PartnerProfile, input: PartnerTaxIdentity) {
  if (!partner.verifiedEmail) throw new RequestError("Подтверди почту.", 403);
  checkAge(input);
  limitTaxChecks(partner.identityId);
  const npd = await checkPayoutTax(input);
  const stamp = Date.now() + "." + Number(npd);
  return { npd, proof: stamp + "." + proofDigest(partner.identityId, input, stamp) };
}

export async function checkPayoutTax(input: PartnerTaxIdentity) {
  const signal = AbortSignal.timeout(15000);
  try {
    if (input.taxStatus === "ip") await checkBusiness(input, signal);
    const data = await lookup("https://statusnpd.nalog.ru/api/v1/tracker/taxpayer_status", signal,
      JSON.stringify({ inn: input.inn, requestDate: partnerToday() }));
    const npd = z.boolean().parse(data.status);
    if (!npd && input.taxStatus === "self") {
      throw new RequestError("Статус самозанятого не подтверждён. Проверь ИНН и регистрацию в «Мой налог».");
    }
    return npd;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(unavailable, 503);
  }
}

export function requireTaxProof(partner: PartnerProfile, input: PartnerAgreement) {
  if (!partner.verifiedEmail || partner.email !== input.email) throw new RequestError("Подтверди почту аккаунта.", 403);
  checkAge(input);
  const [stamp, digest] = [input.proof.slice(0, -65), input.proof.slice(-64)];
  if (!/^\d{13}\.[01]\.[a-f0-9]{64}$/.test(input.proof)
    || Date.now() - Number(stamp.split(".")[0]) > 30 * 60_000
    || !timingSafeEqual(Buffer.from(digest), Buffer.from(proofDigest(partner.identityId, input, stamp)))) {
    throw new RequestError("Вернись к данным партнёра и пройди проверку ФНС ещё раз.", 409);
  }
  return stamp.endsWith(".1");
}

export function signingScope(partner: PartnerProfile, input: PartnerAgreement) {
  const copy = agreementDocuments(input, requireTaxProof(partner, input));
  if ((partner.payoutAccountCount ?? 0) > 1 && partner.payoutAgreement && (partner.taxStatus !== input.taxStatus ||
      partner.name !== input.name || !database().prepare("SELECT 1 FROM partner_tax_details WHERE partner_id=? AND inn=?").get(partner.identityId, input.inn))) {
    throw new RequestError("Перед сменой получателя удали дополнительные счета в профиле.");
  }
  if (input.payoutDetails) {
    const issue = payoutAccountIssue(input.taxStatus, input.payoutDetails.accountNumber);
    if (issue) throw new RequestError(issue);
  } else if (!partner.payoutReady || partner.taxStatus !== input.taxStatus || partner.name !== input.name ||
      !database().prepare("SELECT 1 FROM partner_tax_details WHERE partner_id=? AND inn=?").get(partner.identityId, input.inn)) {
    throw new RequestError("Введи реквизиты для этого получателя заново.");
  }
  const phone = signingNumber(partner.identityId);
  if (phone && input.signingPhone !== phone) throw new RequestError("Укажи номер, с которым подписывал договор. Для смены номера обратись в поддержку.", 403);
  if ((partner.offerAcceptedAt ?? undefined) !== input.expectedOfferAcceptedAt) {
    throw new RequestError("Данные уже изменились. Открой профиль заново.", 409);
  }
  return JSON.stringify(["partner-agreement-sms", copy, input.signingPhone, partner.identityId, input.email, input.expectedOfferAcceptedAt,
    input.proof, input.payoutDetails?.bankBik, input.payoutDetails?.accountNumber]);
}

export function signingNumber(partnerId: string) {
  const row = database().prepare(`SELECT s.phone FROM partner_signatures s JOIN partners p
    ON p.identity_id=s.partner_id AND p.offer_accepted_at=s.accepted_at WHERE p.identity_id=?`).get(partnerId);
  return row ? String(row.phone) : null;
}
