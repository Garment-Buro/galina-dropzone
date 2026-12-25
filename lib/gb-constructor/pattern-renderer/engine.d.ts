import type { Artwork, K52FabricPreview, Seam } from "./layout";
import type { SeamSide } from "./board";
import type { K52Dimensions } from "../k52-dimensions";
import type { K52SleeveProjection } from "./k52-sleeve-projection";

export function createPreview(canvas: HTMLCanvasElement, seams: Seam[], signal: AbortSignal, onView?: (part: number) => void): Promise<{
    update(layers: Artwork[]): void;
    setDimensions(dimensions: K52Dimensions): void;
    setFabric(fabric: K52FabricPreview): void;
    setSleeveProjection(projection: K52SleeveProjection | null): void;
    setZipper(value: import("./finishing").Zipper): void;
    stopCamera(): void;
    focus(part: number): void;
    focusRegion(part: number): void;
    focusSeam(side: SeamSide, reveal: boolean): void;
    revealSeam(side: SeamSide | null): void;
    turn(amount: number): void;
    zoom(factor: number): void;
    measure(): void;
    dispose(): void;
}>;
