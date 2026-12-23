import {
    CONSTRUCTOR_MAX_STAGE_SCALE,
    CONSTRUCTOR_WORK_CONTENT_RATIO,
} from "../constants";
import type { CanvasBounds } from "../types";

export type Point = { x: number; y: number };
// Camera centre is in the same fixed coordinates as the garment and placements.
// Only the view has a zoom factor. Nothing here is part of the saved layout.
export type Camera = { center: Point; scale: number };

export function fitCamera(
    bounds: CanvasBounds,
    screenCenter: Point,
    frameRatio = CONSTRUCTOR_WORK_CONTENT_RATIO,
): Camera {
    return {
        center: { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
        scale: Math.min(2 * screenCenter.x * frameRatio / bounds.width, 2 * screenCenter.y * frameRatio / bounds.height, CONSTRUCTOR_MAX_STAGE_SCALE),
    };
}

export function project(camera: Camera, screenCenter: Point, point: Point): Point {
    return {
        x: screenCenter.x + (point.x - camera.center.x) * camera.scale,
        y: screenCenter.y + (point.y - camera.center.y) * camera.scale,
    };
}

// Keep the point under a finger (or pinch midpoint / cursor) fixed during zoom.
// Limit travel so that even at the edge some of the design remains in view.
export function moveCamera(
    camera: Camera,
    screenCenter: Point,
    bounds: CanvasBounds,
    from: Point,
    to: Point,
    ratio = 1,
    frameRatio = CONSTRUCTOR_WORK_CONTENT_RATIO,
): Camera {
    const fit = fitCamera(bounds, screenCenter, frameRatio);
    const scale = Math.max(fit.scale, Math.min(CONSTRUCTOR_MAX_STAGE_SCALE, camera.scale * ratio));
    if (ratio < 1 && scale === fit.scale) return fit;
    const axis = (key: keyof Point, extent: number) => {
        const anchor = camera.center[key] + (from[key] - screenCenter[key]) / camera.scale;
        const center = anchor - (to[key] - screenCenter[key]) / scale;
        return Math.max(bounds[key], Math.min(bounds[key] + extent, center));
    };
    return { center: { x: axis("x", bounds.width), y: axis("y", bounds.height) }, scale };
}
