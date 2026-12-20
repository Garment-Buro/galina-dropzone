import { z } from "zod";
import { clamp } from "./layout";

const bicepSchema = z.strictObject({
    centerMm: z.number(), startMm: z.number(), stationMm: z.number(), endMm: z.number(), factor: z.number(),
}).refine(value => value.startMm < value.stationMm && value.stationMm < value.endMm);

const sleeveSchema = z.strictObject({
    capUnderarmMm: z.number(), capDepthMm: z.number().positive(), capHeightFactor: z.number(), capShiftMm: z.number(),
    lengthStartMm: z.number(), lengthEndMm: z.number(), bicep: bicepSchema.optional(),
}).refine(value => value.lengthStartMm < value.lengthEndMm);

export const k52SleeveProjectionSchema = z.strictObject({ sleeve1: sleeveSchema, sleeve2: sleeveSchema });
export type K52SleeveProjection = z.infer<typeof k52SleeveProjectionSchema>;

// UV indices 3 and 4 correspond to the reversed sleeve order in the DXF.
export const k52SleeveProjectionOrder = ["sleeve2", "sleeve1"] as const;

export function k52SleevePrintOrigin(outline: readonly [number, number][], projection: z.infer<typeof sleeveSchema>, sleeveMm: number) {
    let minX = Infinity;
    let maxX = -Infinity;
    let top = Infinity;
    for (let [x, y] of outline) {
        const depth = Math.max(projection.capUnderarmMm - y, 0);
        x += projection.capShiftMm * clamp(depth / projection.capDepthMm, 0, 1);
        y -= projection.capHeightFactor * depth;
        y += sleeveMm * clamp((y - projection.lengthStartMm) / (projection.lengthEndMm - projection.lengthStartMm), 0, 1);
        const bicep = projection.bicep;
        if (bicep) {
            const fraction = Math.min((y - bicep.startMm) / (bicep.stationMm - bicep.startMm), (bicep.endMm - y) / (bicep.endMm - bicep.stationMm));
            const t = clamp(fraction, 0, 1);
            x += (x - bicep.centerMm) * bicep.factor * t * t * (3 - 2 * t);
        }
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        top = Math.min(top, y);
    }
    return { centerX: (minX + maxX) / 2, top };
}
