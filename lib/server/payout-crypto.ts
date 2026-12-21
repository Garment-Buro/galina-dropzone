import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { payoutDetailsSchema } from "@/lib/partner-account";
import type { PartnerPayoutDetails } from "@/lib/contracts";
import { RequestError } from "./errors";

function payoutKey() {
  const value = process.env.DROPZONE_PAYOUT_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new RequestError("Хранилище реквизитов недоступно. Обратитесь в поддержку.", 503);
  }
  return Buffer.from(value, "hex");
}

export function sealPayout(context: string[], value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", payoutKey(), iv);
  cipher.setAAD(Buffer.from(JSON.stringify(context)));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv, encrypted, cipher.getAuthTag()].map(part =>
    typeof part === "string" ? part : part.toString("base64url")).join(".");
}

export function openPayout(context: string[], value: string) {
  const [version, iv, data, tag, extra] = value.split(".");
  if (version !== "v1" || !iv || !data || !tag || extra !== undefined) throw new Error("Invalid encrypted payout");
  const cipher = createDecipheriv("aes-256-gcm", payoutKey(), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  cipher.setAAD(Buffer.from(JSON.stringify(context)));
  cipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([cipher.update(Buffer.from(data, "base64url")), cipher.final()]).toString("utf8");
}

export function sealAccount(owner: string, id: string, { bankBik, accountNumber }: PartnerPayoutDetails) {
  const details = payoutDetailsSchema.parse({ bankBik, accountNumber });
  return sealPayout(["account", owner, id], JSON.stringify(details));
}

export function openAccount(owner: string, id: string, sealed: string) {
  return payoutDetailsSchema.parse(JSON.parse(openPayout(["account", owner, id], sealed)));
}
