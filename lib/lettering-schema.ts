import { z } from "zod";
import { inscriptionLimit, letteringFonts, letteringLimit } from "@/lib/contracts";

export const fieldStyleSchema = z.strictObject({
  fontId: z.enum(["manrope", "inter", "mono", "serif"]),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});
export const fieldStylesSchema = z.record(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/), fieldStyleSchema);

export const letteringSchema = z.array(z.object({
  text: z.string().trim().min(1).max(inscriptionLimit),
  font: z.enum(letteringFonts),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  x: z.number().min(10).max(90),
  y: z.number().min(10).max(90),
  scale: z.number().min(.6).max(1.6),
})).max(letteringLimit);
