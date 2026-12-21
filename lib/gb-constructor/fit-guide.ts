import { DEFAULT_GARMENT_DIMENSIONS, DEFAULT_SIZE_DIMENSIONS, SIZE_FIT_RANGES } from "./constants";
import type { GarmentFit } from "./types";

export type LengthScale = {
    min: number;
    max: number;
    defaultValue: number;
    minHeight: number;
    maxHeight: number;
};

export type FitGuide = {
    scales: Record<string, LengthScale>;
    photo?: { size: string; width: number; length: number; name?: string; height?: number };
};

export function lengthScale(size: string, guide?: FitGuide, baseLength?: number): LengthScale {
    const configured = guide?.scales[size];
    if (configured) return configured;
    const height = (SIZE_FIT_RANGES[size] ?? SIZE_FIT_RANGES.M).length;
    const base = baseLength ?? (DEFAULT_SIZE_DIMENSIONS[size] ?? DEFAULT_GARMENT_DIMENSIONS).heightCm;
    // The pilot starts with equal endpoints in the directory. Until the real
    // endpoints are entered, each centimetre of length represents 2 cm of height.
    return {
        defaultValue: base,
        min: base + (height.min - height.defaultValue) / 2,
        max: base + (height.max - height.defaultValue) / 2,
        minHeight: height.min,
        maxHeight: height.max,
    };
}

export function heightForLength(scale: LengthScale, length: number) {
    const fraction = (length - scale.min) / (scale.max - scale.min);
    return Math.round(scale.minHeight + fraction * (scale.maxHeight - scale.minHeight));
}

export function lengthStep(scale: LengthScale) {
    const values = [scale.min, scale.max, scale.defaultValue];
    if (values.every(Number.isInteger)) return 1;
    return values.every(value => Number.isInteger(value * 10)) ? 0.1 : 0.01;
}

export function matchesLength(scale: LengthScale, fit: { garmentLengthCm?: number; lengthCm: number }) {
    const length = fit.garmentLengthCm;
    if (length === undefined) return false;
    const steps = (length - scale.min) / lengthStep(scale);
    return length >= scale.min && length <= scale.max && Math.abs(steps - Math.round(steps)) < 1e-6
        && fit.lengthCm === heightForLength(scale, length);
}

export function withLength(fit: GarmentFit, scale: LengthScale, length = scale.defaultValue): GarmentFit {
    return {
        ...fit, garmentLengthCm: length, lengthCm: heightForLength(scale, length),
        lengthRange: { min: scale.minHeight, max: scale.maxHeight },
    };
}

export function restoreLength(fit: GarmentFit, scale: LengthScale) {
    if (matchesLength(scale, fit)) return fit;
    // Old drafts contain only the wearer's height. Find the nearest slider stop.
    const fraction = (fit.lengthCm - scale.minHeight) / (scale.maxHeight - scale.minHeight);
    const step = lengthStep(scale);
    const length = fit.garmentLengthCm ?? scale.min + fraction * (scale.max - scale.min);
    const snapped = scale.min + Math.round((length - scale.min) / step) * step;
    return withLength(fit, scale, Math.min(scale.max, Math.max(scale.min, Number(snapped.toFixed(2)))));
}
