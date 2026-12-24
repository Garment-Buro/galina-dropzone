import { clientId } from "@/lib/gb-constructor/client-id";
import { z } from "zod";

export const k52Axes = {
    lengthMm: { label: "Длина корпуса", tab: "Корпус", limit: 50 },
    widthMm: { label: "Ширина корпуса", tab: "Ширина", limit: 45 },
    sleeveMm: { label: "Длина рукавов", tab: "Рукава", limit: 40 },
} as const;

export const k52QaAxes = { ...k52Axes, bicepMm:{ label:"Ширина рукава в пробной точке", tab:"Рукав QA", limit:20 },
    hemMm:{ label:"Ширина по низу", tab:"Низ QA", limit:20 } } as const;
export type K52Axis = keyof typeof k52QaAxes;

export const isK52QaAxis = (axis: K52Axis) => !Object.hasOwn(k52Axes, axis);
export const k52AxisNames = (allowQa: boolean) => Object.keys(allowQa ? k52QaAxes : k52Axes) as K52Axis[];

export const k52DimensionsSchema = z.strictObject({
    lengthMm: z.number().int().min(-k52Axes.lengthMm.limit).max(k52Axes.lengthMm.limit),
    widthMm: z.number().int().min(-k52Axes.widthMm.limit).max(k52Axes.widthMm.limit),
    sleeveMm: z.number().int().min(-k52Axes.sleeveMm.limit).max(k52Axes.sleeveMm.limit),
    bicepMm: z.number().int().min(-k52QaAxes.bicepMm.limit).max(k52QaAxes.bicepMm.limit).optional(),
    hemMm: z.number().int().min(-k52QaAxes.hemMm.limit).max(k52QaAxes.hemMm.limit).optional(),
});

export type K52Dimensions = z.infer<typeof k52DimensionsSchema>;
export const baseK52Dimensions: K52Dimensions = { lengthMm: 0, widthMm: 0, sleeveMm: 0 };

export const k52QaPrintSize = { minMm: 5, maxMm: 320, startingWidthMm: 80 } as const;
export const k52QaPrintPosition = { minX: -400, maxX: 400, maxY: 750 } as const;
export const k52QaPrintPanels = {
    back: { label: "Спинка", previewPart: 0, rotationToDxfDeg: 0, xFromCenterMm: 60, downFromTopMm: 450 },
    front_right: { label: "Правая полочка", previewPart: 1, rotationToDxfDeg: 180, xFromCenterMm: 0, downFromTopMm: 450 },
    front_left: { label: "Левая полочка", previewPart: 2, rotationToDxfDeg: 180, xFromCenterMm: 0, downFromTopMm: 450 },
    sleeve2: { label: "Правый рукав", previewPart: 3, rotationToDxfDeg: 0, xFromCenterMm: 0, downFromTopMm: 340 },
    sleeve1: { label: "Левый рукав", previewPart: 4, rotationToDxfDeg: 180, xFromCenterMm: 0, downFromTopMm: 340 },
} as const;
export type K52QaPrintPanel = keyof typeof k52QaPrintPanels;
export type K52QaPrintPreview = {
    panel: K52QaPrintPanel;
    outline: [number, number][];
    viewBox: [number, number, number, number];
    image: string;
    pixels: K52PrintPixels;
};
export type K52PrintPixels = { width: number; height: number };

export function k52PrintHeightMm(widthMm: number, pixels: K52PrintPixels) {
    return Math.round(100 * widthMm * pixels.height / pixels.width) / 100;
}

export function k52PrintWidthLimits(pixels: K52PrintPixels) {
    const ratio = pixels.width / pixels.height;
    const { minMm, maxMm } = k52QaPrintSize;
    return { min: Math.max(minMm, Math.ceil(minMm * ratio)), max: Math.min(maxMm, Math.floor(maxMm * ratio)) };
}

export const k52QaPngSchema=z.strictObject({
    originalId: z.uuid(),
    panel: z.enum(Object.keys(k52QaPrintPanels) as K52QaPrintPanel[]).optional(),
    widthMm: z.int().min(k52QaPrintSize.minMm).max(k52QaPrintSize.maxMm),
    heightMm: z.number().min(k52QaPrintSize.minMm).max(k52QaPrintSize.maxMm),
    xFromCenterMm:z.int().min(k52QaPrintPosition.minX).max(k52QaPrintPosition.maxX),
    downFromTopMm:z.int().min(0).max(k52QaPrintPosition.maxY),
});
export type K52QaPng=z.infer<typeof k52QaPngSchema>;
export const k52SelectionSchema = z.strictObject({
    dimensions: k52DimensionsSchema,
    calculationId: z.string().regex(/^[0-9a-f]{64}$/),
    fixturePrint: z.literal("k52-qa-back-80x50-v1").optional(),
    qaPng:k52QaPngSchema.optional(),
}).refine(value=>!value.fixturePrint || !value.qaPng,"Выберите один учебный принт.");

export type K52Selection = z.infer<typeof k52SelectionSchema>;

export function sameK52Dimensions(left: K52Dimensions, right: K52Dimensions) {
    return left.lengthMm === right.lengthMm && left.widthMm === right.widthMm && left.sleeveMm === right.sleeveMm &&
        (left.bicepMm ?? 0) === (right.bicepMm ?? 0) && (left.hemMm ?? 0) === (right.hemMm ?? 0);
}

export function k52PatternQuery(dimensions: K52Dimensions) {
    const query = new URLSearchParams({ lengthMm: String(dimensions.lengthMm) });
    if (dimensions.widthMm) query.set("widthMm", String(dimensions.widthMm));
    if (dimensions.sleeveMm) query.set("sleeveMm", String(dimensions.sleeveMm));
    if (dimensions.bicepMm) query.set("bicepMm", String(dimensions.bicepMm));
    if (dimensions.hemMm) query.set("hemMm", String(dimensions.hemMm));
    return query;
}

type K52ScratchFit = { dimensions: K52Dimensions; axis: K52Axis };
const k52ScratchTag = "dropzoneK52ScratchV1";
const k52ScratchPrefix = "dropzone:k52-scratch:v1:";
const scratchState = z.strictObject({
    scope: z.enum(["qa:home:new:6", "qa:partner:new:6"]),
    entry: z.uuid(),
});
const scratchFit = z.strictObject({
    dimensions: k52DimensionsSchema,
    axis: z.custom<K52Axis>(value=>typeof value==="string" && Object.hasOwn(k52QaAxes,value)),
});
function openScratchState() {
    return scratchState.safeParse(window.history.state?.[k52ScratchTag]);
}
export function k52ScratchKey(scope: string): string | undefined {
    try {
        const prior = openScratchState();
        if (prior.success && prior.data.scope === scope) return k52ScratchPrefix+prior.data.entry;
        const candidate=scratchState.parse({ scope, entry:clientId() });
        window.history.replaceState({ ...window.history.state,[k52ScratchTag]:candidate },"");
        return k52ScratchPrefix+candidate.entry;
    } catch { return undefined; }
}
export function readK52Scratch(key: string): K52ScratchFit | undefined {
    try {
        const raw=window.sessionStorage.getItem(key);
        if (!raw || raw.length>500) return;
        const parsed=scratchFit.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : undefined;
    } catch { return undefined; }
}
export function writeK52Scratch(key:string, state:K52ScratchFit | undefined) {
    try {
        if (state) window.sessionStorage.setItem(key,JSON.stringify(scratchFit.parse(state)));
        else window.sessionStorage.removeItem(key);
    } catch { /* browser storage is optional */ }
}
export function k52FileName({ lengthMm, widthMm, sleeveMm, bicepMm, hemMm }: K52Dimensions) {
    const signed = (value: number) => value < 0 ? String(value) : `+${value}`;
    const suffix = widthMm || sleeveMm ? `-width${signed(widthMm)}mm-sleeve${signed(sleeveMm)}mm` : "";
    return `K52-TEST-length${signed(lengthMm)}mm${suffix}${bicepMm ? `-bicep${signed(bicepMm)}mm` : ""}${hemMm ? `-hem${signed(hemMm)}mm` : ""}.dxf`;
}
