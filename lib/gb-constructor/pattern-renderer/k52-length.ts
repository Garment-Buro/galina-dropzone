export const k52LengthFit = {
    limitMm: 50,
    topY: 1.24,
    bottomY: 1.05,
    // The existing print map expresses panel positions in millimeters from the shoulder.
    patternStartMm: 765.01 * .60,
    patternEndMm: 765.01 * .85,
} as const;

export const k52LengthParts = new Set(["Front_R", "Front_L", "Back", "Pocket_R", "Pocket_L", "Waistband"]);

export function k52LengthY(y: number, deltaMm: number): number {
    const { topY, bottomY } = k52LengthFit;
    const fraction = Math.max(0, Math.min(1, (topY - y) / (topY - bottomY)));
    const weight = fraction * fraction * (3 - 2 * fraction);
    return y - deltaMm * .001 * weight;
}
