import { z } from "zod";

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

export const credentialsSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email({ error: "Проверь email." })),
  password: z.string().min(1).max(partnerPasswordMaxLength),
});

export const partnerDetailsSchema = credentialsSchema.extend({
  name: z.string().trim().min(1, "Введи имя.").max(100).refine(
    (name) => !/[\p{Cc}\u2028\u2029]/u.test(name), "Введи имя в одну строку.",
  ),
  birthDate: z.iso.date({ error: "Проверь дату рождения." })
    .refine((date) => date <= partnerToday() && date >= "1900-01-01", "Проверь дату рождения."),
  password: z.string()
    .min(partnerPasswordMinLength, `В пароле должно быть не меньше ${partnerPasswordMinLength} символов.`)
    .max(partnerPasswordMaxLength),
});
