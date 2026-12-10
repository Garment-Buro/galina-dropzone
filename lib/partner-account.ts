import { z } from "zod";
import type { PartnerProfile } from "@/lib/contracts";

export const partnerPasswordMinLength = 12;
export const partnerPasswordMaxLength = 128;
export const demoSigningCode = "246810";

const localDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Minsk", year: "numeric", month: "2-digit", day: "2-digit",
});
const agePlural = new Intl.PluralRules("ru");

export function partnerToday() {
  return localDate.format(new Date());
}

export function partnerAge(birthDate: string) {
  const today = partnerToday();
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

export function formatPartnerAge(age: number) {
  const plural = agePlural.select(age);
  const unit = plural === "one" ? "год" : plural === "few" ? "года" : "лет";
  return `${age} ${unit}`;
}

export const partnerEmailSchema = z.string().trim().toLowerCase()
  .min(1, "Введи электронную почту.")
  .max(254, "В адресе почты должно быть не больше 254 символов.")
  .pipe(z.email({ error: "Введи почту в формате name@example.com." }));

export const credentialsSchema = z.strictObject({
  email: partnerEmailSchema,
  password: z.string().min(1).max(partnerPasswordMaxLength),
});

export const partnerDetailsSchema = credentialsSchema.extend({
  name: z.string().trim().min(1, "Введи ФИО.").max(100, "В ФИО должно быть не больше 100 символов.").refine(
    (name) => !/[\p{Cc}\u2028\u2029]/u.test(name), "Введи имя в одну строку.",
  ),
  birthDate: z.iso.date({ error: "Проверь дату рождения." })
    .refine((date) => date <= partnerToday() && date >= "1900-01-01", "Проверь дату рождения."),
  password: z.string()
    .min(partnerPasswordMinLength, `В пароле должно быть не меньше ${partnerPasswordMinLength} символов.`)
    .max(partnerPasswordMaxLength, `В пароле должно быть не больше ${partnerPasswordMaxLength} символов.`),
});

export const payoutDetailsSchema = z.strictObject({
  bankBik: z.string().regex(/^[0-9]{9}$/, "БИК банка должен содержать 9 цифр."),
  accountNumber: z.string().regex(/^[0-9]{20}$/, "Номер счёта должен содержать 20 цифр."),
});

export function getPayoutRegistrationIdentity(partner: PartnerProfile) {
  const { email, name, birthDate, taxStatus, verificationMethod, offerAcceptedAt, parentConsent, selfEmployedVerified } = partner;
  if (!partner.profileComplete || !partner.verifiedEmail || !offerAcceptedAt
    || !email || !name || !birthDate || !taxStatus || !verificationMethod
    || (taxStatus === "self" && !selfEmployedVerified)) return;

  return { email, name, birthDate, taxStatus, verificationMethod, offerAcceptedAt, parentConsent, selfEmployedVerified, payoutLast4: partner.payoutLast4 };
}
