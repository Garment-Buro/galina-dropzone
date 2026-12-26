import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { sendSigningSms } from "./sms-aero";
import { isIP } from "node:net";
import { database, transaction } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { partnerEmailCodeSecret, sendPartnerEmailCode } from "@/lib/server/partner-email";
import { signInVerifiedPartner } from "@/lib/server/partners";

const minute = 60_000;
const codeLifetime = 10 * minute;
const resendDelay = 45_000;
const deliveryWindow = 60 * minute;
const deliveryEmailLimit = 5;
const deliveryIpLimit = 30;
const verificationWindow = 15 * minute;
const verificationEmailLimit = 15;
const verificationIpLimit = 60;
const attemptsPerCode = 5;
const rateMessage = "Слишком много попыток. Попробуйте позже.";

interface ChallengeRow {
  email: string;
  code_digest: string;
  expires_at: number;
  attempts: number;
  status: "pending" | "sent" | "closed";
}

function hmac(secret: string, purpose: string, ...values: string[]) {
  return createHmac("sha256", secret).update(JSON.stringify([purpose, ...values])).digest("hex");
}

function ipKey(secret: string, address: string | null) {
  const value = address?.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, "") ?? "";
  return hmac(secret, "partner-email-ip", isIP(value) ? value : "unknown");
}

export function requestPartnerEmailCode(email: string, address: string | null) {
  return requestCode(email, address, "partner-email-code");
}

export function requestSigningSms(email: string, address: string | null, scope: string, phone: string, payout = false) {
  return requestCode("sms:" + email, address, scope, phone, payout);
}

async function requestCode(email: string, address: string | null, scope: string, phone?: string, payout = false) {

  const secret = partnerEmailCodeSecret();
  const ip = ipKey(secret, address);
  const smsKey = phone ? hmac(secret, "sms-number", phone) : null;
  const challengeId = randomUUID();
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const requestedAt = transaction((db) => {
    const now = Date.now();
    const cutoff = now - deliveryWindow;
    db.prepare("DELETE FROM partner_email_codes WHERE requested_at <= ?").run(cutoff);
    const recent = db.prepare(`
      SELECT COUNT(*) AS count, MAX(CASE WHEN delivery_failed = 0 THEN requested_at END) AS latest
      FROM partner_email_codes WHERE (email = ? OR sms_key = ?) AND requested_at > ?
    `).get(email, smsKey, cutoff) as { count: number; latest: number | null };
    const perIp = db.prepare("SELECT COUNT(*) AS count FROM partner_email_codes WHERE ip_key = ? AND requested_at > ?")
      .get(ip, cutoff) as { count: number };
    if ((recent.latest !== null && now - recent.latest < resendDelay)
      || recent.count >= deliveryEmailLimit || perIp.count >= deliveryIpLimit) {
      throw new RequestError(rateMessage, 429);
    }

    db.prepare(`
      INSERT INTO partner_email_codes (id, email, sms_key, ip_key, code_digest, requested_at, expires_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
    `).run(challengeId, email, smsKey, ip, hmac(secret, scope, challengeId, email, code), now, now + codeLifetime);
    return now;
  });

  try {
    if (phone) await sendSigningSms(phone, code, payout);
    else await sendPartnerEmailCode(email, code);
  } catch {
    database().prepare("UPDATE partner_email_codes SET status = 'closed', code_digest = '', delivery_failed = 1 WHERE id = ?")
      .run(challengeId);
    throw new RequestError("Не удалось отправить код. Попробуйте позже.", 503);
  }

  const delivered = transaction((db) => {
    const newer = db.prepare("SELECT 1 FROM partner_email_codes WHERE email = ? AND requested_at > ? AND status = 'sent'")
      .get(email, requestedAt);
    if (newer || Date.now() >= requestedAt + codeLifetime) {
      db.prepare("UPDATE partner_email_codes SET status = 'closed', code_digest = '' WHERE id = ?").run(challengeId);
      return false;
    }
    db.prepare(`
      UPDATE partner_email_codes SET status = 'closed', code_digest = ''
      WHERE email = ? AND requested_at < ? AND status <> 'closed'
    `).run(email, requestedAt);
    return db.prepare("UPDATE partner_email_codes SET status = 'sent' WHERE id = ? AND status = 'pending'")
      .run(challengeId).changes === 1;
  });
  if (!delivered) throw new RequestError("Не удалось отправить код. Попробуйте позже.", 503);
  return { challengeId, resendAt: new Date(requestedAt + resendDelay).toISOString() };
}

export function verifyPartnerEmailCode(
  challengeId: string,
  code: string,
  address: string | null,
  previousToken?: string,
) {
  return consumeEmailCode(challengeId, code, address, "partner-email-code",
    (db, email) => signInVerifiedPartner(db, email, previousToken));
}

export function verifySigningCode(challengeId: string, code: string, address: string | null, scope: string, email: string) {
  consumeEmailCode(challengeId, code, address, scope, (_, recipient) => {
    if ("sms:" + email !== recipient) throw new RequestError("Проверь почту аккаунта.", 403);
    return true;
  });
}

function consumeEmailCode<T extends object | boolean>(
  challengeId: string, code: string, address: string | null, scope: string,
  consume: (db: ReturnType<typeof database>, email: string) => T,
) {
  const secret = partnerEmailCodeSecret();
  const ip = ipKey(secret, address);
  const result = transaction((db) => {
    const now = Date.now();
    const cutoff = now - verificationWindow;
    db.prepare("DELETE FROM partner_email_code_attempts WHERE attempted_at <= ?").run(cutoff);
    db.prepare("DELETE FROM partner_email_codes WHERE requested_at <= ?").run(now - deliveryWindow);
    const perIp = db.prepare("SELECT COUNT(*) AS count FROM partner_email_code_attempts WHERE ip_key = ? AND attempted_at > ?")
      .get(ip, cutoff) as { count: number };
    if (perIp.count >= verificationIpLimit) return "limited";

    const row = db.prepare("SELECT email, code_digest, expires_at, attempts, status FROM partner_email_codes WHERE id = ?")
      .get(challengeId) as ChallengeRow | undefined;
    const active = row && row.status === "sent" && row.expires_at > now && row.attempts < attemptsPerCode;
    const emailKey = active ? hmac(secret, "partner-email-attempt", row.email) : null;
    if (emailKey) {
      const perEmail = db.prepare(`
        SELECT COUNT(*) AS count FROM partner_email_code_attempts WHERE email_key = ? AND attempted_at > ?
      `).get(emailKey, cutoff) as { count: number };
      if (perEmail.count >= verificationEmailLimit) return "limited";
    }

    db.prepare("INSERT INTO partner_email_code_attempts (ip_key, email_key, attempted_at) VALUES (?, ?, ?)")
      .run(ip, emailKey, now);
    if (!active) return "invalid";

    const expected = Buffer.from(row.code_digest, "hex");
    const actual = Buffer.from(hmac(secret, scope, challengeId, row.email, code), "hex");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      const exhausted = row.attempts + 1 >= attemptsPerCode;
      db.prepare("UPDATE partner_email_codes SET attempts = attempts + 1, status = ?, code_digest = ? WHERE id = ?")
        .run(exhausted ? "closed" : "sent", exhausted ? "" : row.code_digest, challengeId);
      return "invalid";
    }

    let consumed: T;
    try {
      consumed = consume(db, row.email);
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) return error;
      throw error;
    }

    db.prepare("UPDATE partner_email_codes SET status = 'closed', code_digest = '' WHERE id = ?").run(challengeId);
    return consumed;
  });

  if (result === "limited") throw new RequestError(rateMessage, 429);
  if (result === "invalid") throw new RequestError("Код неверный или устарел. Запросите новый при необходимости.", 400);
  if (result instanceof RequestError) throw result;
  return result;
}
