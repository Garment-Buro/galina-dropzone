export const k52LengthFit = {
    topY: 1.24,
    bottomY: 1.05,
    // The existing print map expresses panel positions in millimeters from the shoulder.
    patternStartMm: 765.01 * .60,
    patternEndMm: 765.01 * .85,
} as const;

export const k52LengthParts = new Set(["Front_R", "Front_L", "Back", "Pocket_R", "Pocket_L", "Waistband"]);

export const k52WidthFit = {
    topY: 1.56, bottomY: 1.28, fullAtX: .18, flatBackMm: 721.4,
    patternStartMm: 91.8, patternEndMm: 359.55,
} as const;

export const k52SleeveFit = {
    patternStartMm: 649.56 * .55,
    patternEndMm: 649.56 * .85,
    directions: [
        [-.1103, -.9885, .1039],
        [.0902, -.9899, .1093],
    ],
} as const;

function smooth(fraction: number) {
    const t = Math.max(0, Math.min(1, fraction));
    return t * t * (3 - 2 * t);
}

export function k52LengthY(y: number, deltaMm: number): number {
    const { topY, bottomY } = k52LengthFit;
    return y - deltaMm * .001 * smooth((topY - y) / (topY - bottomY));
}

export function k52WidthX(x: number, y: number, deltaMm: number): number {
    const { topY, bottomY, fullAtX } = k52WidthFit;
    return x + Math.sign(x) * deltaMm * .0005 * smooth(Math.abs(x) / fullAtX) * smooth((topY - y) / (topY - bottomY));
}

export function k52PrintCenterX(outline: readonly [number, number][], part: number, deltaMm: number): number {
    const { flatBackMm, patternStartMm, patternEndMm } = k52WidthFit;
    const axis = part === 2 ? 0 : flatBackMm / 2;
    let min = Infinity;
    let max = -Infinity;
    for (const [x, y] of outline) {
        const weight = smooth((y - patternStartMm) / (patternEndMm - patternStartMm));
        const changed = x + deltaMm * (x - axis) / flatBackMm * weight;
        min = Math.min(min, changed);
        max = Math.max(max, changed);
    }
    return (min + max) / 2;
}

export function k52SleeveWeight(panelY: number) {
    const { patternStartMm, patternEndMm } = k52SleeveFit;
    return smooth((panelY - patternStartMm) / (patternEndMm - patternStartMm));
}
