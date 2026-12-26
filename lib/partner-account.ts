import { z } from "zod";
import { registrationTaxStatuses } from "@/lib/contracts";

export const partnerPasswordMinLength = 12;
export const partnerPasswordMaxLength = 128;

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

const dateError = "Проверь дату рождения. Нужна дата в формате ДД.ММ.ГГГГ.";
export const taxIdentitySchema = z.strictObject({
  birthDate: z.iso.date({ error: dateError })
    .refine(date => date <= partnerToday() && date >= "1900-01-01", dateError),
  name: z.string().trim().max(100).regex(/^\p{L}[\p{L}’' -]* +\p{L}[\p{L}’' -]*$/u,
    "Укажи фамилию и имя. Отчество можно пропустить."),
  inn: z.string().regex(/^(?!([0-9])\1+$)\d{12}$/, "Проверь 12 цифр ИНН."),
  ogrnip: z.string().regex(/^(?!([0-9])\1+$)\d{15}$/, "Проверь 15 цифр ОГРНИП.").optional(),
  taxStatus: z.enum(registrationTaxStatuses),
}).refine(data => (data.taxStatus === "ip") === Boolean(data.ogrnip), {
  path: ["ogrnip"], message: "Проверь 15 цифр ОГРНИП.",
});

export const payoutDetailsSchema = z.strictObject({
  bankBik: z.string().regex(/^[0-9]{9}$/, "Проверь 9 цифр БИК банка."),
  accountNumber: z.string().regex(/^[0-9]{20}$/, "Введи 20 цифр номера счёта. Номер карты не подходит."),
}).refine(({ bankBik, accountNumber }) => validSettlementAccount(bankBik, accountNumber), {
  path: ["accountNumber"], message: "Номер счёта не соответствует БИК. Проверь реквизиты в банке.",
});

export function validSettlementAccount(bik: string, account: string) {
  if (!/^\d{9}$/.test(bik) || !/^\d{20}$/.test(account) || /^0+$/.test(bik) || /^0+$/.test(account)) return false;
  return [...(bik.slice(-3) + account)].reduce((sum, digit, index) =>
    sum + Number(digit) * [7, 1, 3][index % 3], 0) % 10 === 0;
}

export function payoutAccountIssue(status: string | null, account: string) {
  if (status === "ip" && !account.startsWith("40802810")) return "Для ИП укажи рублёвый расчётный счёт ИП (40802).";
  if (status === "self" && !account.startsWith("40817810")) return "Укажи рублёвый личный счёт (40817).";
}
