import { z } from "zod";

export const profileAvatars = [
  { id: "hoodie", label: "Худи" },
  { id: "scissors", label: "Портновские ножницы" },
  { id: "denim", label: "Деним со стразами" },
  { id: "spool", label: "Катушка ниток" },
  { id: "zipper", label: "Молния" },
  { id: "tape", label: "Сантиметровая лента" },
] as const;

export const profileNameLimit = 32;
export const profileNameSchema = z.string().trim()
  .min(1, "Введи имя профиля.")
  .max(profileNameLimit, `Имя профиля должно быть не длиннее ${profileNameLimit} символов.`)
  .refine((name) => !/[\p{Cc}\u2028\u2029]/u.test(name), "Введи имя в одну строку.");

export const profileAvatarSchema = z.enum(profileAvatars.map(({ id }) => id));
export const profileAppearanceUpdateSchema = z.strictObject({
  displayName: profileNameSchema.optional(),
  avatarId: profileAvatarSchema.optional(),
}).refine(({ displayName, avatarId }) => displayName !== undefined || avatarId !== undefined);

export type ProfileAvatarId = z.infer<typeof profileAvatarSchema>;
export type ProfileAppearanceUpdate = z.infer<typeof profileAppearanceUpdateSchema>;
export type ProfileAppearance = { displayName: string; avatarId: ProfileAvatarId };
