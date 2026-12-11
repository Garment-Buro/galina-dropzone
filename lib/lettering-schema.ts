import { z } from "zod";
import { inscriptionLimit, letteringFonts, letteringLimit } from "@/lib/contracts";

export const letteringSchema = z.array(z.object({
  text: z.string().trim().min(1).max(inscriptionLimit),
  font: z.enum(letteringFonts),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  x: z.number().min(10).max(90),
  y: z.number().min(10).max(90),
  scale: z.number().min(.6).max(1.6),
})).max(letteringLimit);
