import type { Artwork, Seam } from "./layout";
import type { SeamSide } from "./board";
import type { K52Dimensions } from "../k52-dimensions";

export function createPreview(canvas: HTMLCanvasElement, seams: Seam[], signal: AbortSignal): Promise<{
    update(layers: Artwork[]): void;
    setDimensions(dimensions: K52Dimensions): void;
    focus(part: number): void;
    focusSeam(side: SeamSide, reveal: boolean): void;
    revealSeam(side: SeamSide | null): void;
    turn(amount: number): void;
    zoom(factor: number): void;
    measure(): void;
    dispose(): void;
}>;
