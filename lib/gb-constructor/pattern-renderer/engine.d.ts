import type { Artwork, Seam } from "./layout";
import type { SeamSide } from "./board";

export function createPreview(canvas: HTMLCanvasElement, seams: Seam[], signal: AbortSignal): Promise<{
    update(layers: Artwork[]): void;
    setBodyLength(deltaMm: number): void;
    focus(part: number): void;
    focusSeam(side: SeamSide, reveal: boolean): void;
    revealSeam(side: SeamSide | null): void;
    turn(amount: number): void;
    zoom(factor: number): void;
    measure(): void;
    dispose(): void;
}>;
