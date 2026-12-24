import type { Point } from "./board";
import { distressPattern, softDistressStamp, wearPreset, type WearPreset } from "./distress-texture";
import { parts, type Artwork, type PatternLayout } from "./layout";
import { nearbyEdge } from "./schematic";
import type { K52Dimensions } from "../k52-dimensions";

export const metals = [
    { name: "Серебро", color: "#c5c6c8" }, { name: "Золото", color: "#e1b654" },
    { name: "Графит", color: "#53555c" }, { name: "Медь", color: "#ca8055" },
];
export const tapes = [
    { name: "Чёрная", color: "#101112" }, { name: "Серая", color: "#787b80" },
    { name: "Молочная", color: "#eee5cf" }, { name: "Бордовая", color: "#8e2335" },
];
export type Zipper = { tape: string; teeth: string; alloy: "steel" | "brass" | "zinc"; pull: "bar" | "ring" | "loop" };
export const originalZip: Zipper = { tape: tapes[0].color, teeth: metals[0].color, alloy: "steel", pull: "bar" };
export const isCustomZip = (zip: Zipper) => (Object.keys(originalZip) as (keyof Zipper)[]).some(key => zip[key] !== originalZip[key]);
// Distance between the upper and lower center-front reference points, paths 196 and 197.
// This is an opening measurement, not a supplier's nominal zipper length.
export const openingMm = (lengthMm: number) => 625 + lengthMm;

export type Stud = { kind: "rivets"; diameter: number; step: number; color: string };
export type Brush = { kind: "distress"; width: number; intensity: number; preset?: WearPreset };
export type Tool = Stud | Brush;
export type Mark = { tool: Tool; path: Point[]; stamps: Point[] };

function sample(path: Point[], step: number, limit: number) {
    const points = [path[0]];
    let rest = step;
    for (let i = 1; i < path.length; i++) {
        const a = path[i-1], dx = path[i].x - a.x, dy = path[i].y - a.y;
        const length = Math.hypot(dx, dy);
        for (; rest <= length && length > 0; rest += step) {
            if (points.length >= limit) return points;
            points.push({ x: a.x + dx * rest / length, y: a.y + dy * rest / length });
        }
        rest -= length;
    }
    return points;
}

export function globalPoints(art: Artwork, points: Point[]) {
    const rad = art.angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
    return points.map(p => ({ x: art.x + c*p.x - s*p.y, y: art.y + s*p.x + c*p.y }));
}

function drawMark(image: HTMLCanvasElement, width: number, height: number, { tool, stamps }: Mark, anchor: Point) {
    const ctx = image.getContext("2d")!;
    const scale = Math.min(7, 768 / Math.max(width, height));
    image.width = Math.ceil(width * scale);
    image.height = Math.ceil(height * scale);
    ctx.translate(image.width / 2, image.height / 2);
    ctx.scale(image.width / width, image.height / height);
    if (tool.kind === "distress") {
        // The soft stroke is only a coverage mask. Fabric detail is sampled once
        // in panel-mm coordinates, so moving farther does not repeat dots.
        const d = tool.width;
        const stamp = softDistressStamp();
        for (const { x, y } of stamps) ctx.drawImage(stamp, x-d/2, y-d/2, d, d);
        const tile = distressPattern(ctx, wearPreset(tool.preset), anchor);
        ctx.globalCompositeOperation = "source-in";
        ctx.globalAlpha = tool.intensity / 100;
        ctx.fillStyle = tile;
        ctx.fillRect(-width/2-1,-height/2-1,width+2,height+2);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        return;
    }
    for (const { x, y } of stamps) {
        if (tool.kind === "rivets") {
            const r = tool.diameter / 2;
            const lens = ctx.createRadialGradient(x-r*.32, y-r*.42, 0, x, y, r);
            lens.addColorStop(0, "#fff");
            lens.addColorStop(.4, tool.color);
            lens.addColorStop(.8, "#333337");
            lens.addColorStop(1, tool.color);
            ctx.fillStyle = lens;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fill();
        }
    }
}

export function makeMark(tool: Tool, path: Point[], part: number, id: string): Artwork {
    const size = tool.kind === "rivets" ? tool.diameter : tool.width;
    const points = tool.kind === "rivets" ? sample(path, tool.step, 128) : sample(path, Math.max(2, size * .20), 4096);
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
    const width = Math.max(...xs) - Math.min(...xs) + size, height = Math.max(...ys) - Math.min(...ys) + size;
    const local = (p: Point) => ({ x: p.x - x, y: p.y - y });
    const mark: Mark = { tool, path: path.map(local), stamps: points.map(local) };
    const image = document.createElement("canvas");
    drawMark(image, width, height, mark, { x, y });
    const name = tool.kind === "rivets" ? `Заклёпки · ${points.length} шт.` : `Дистресс · ${size} мм`;
    return { id, part, x, y, width, height, image, mark, name, wrap: false, angle: 0 };
}

export function decorationMap(layout: PatternLayout, layers: Artwork[], zipper: Zipper, dimensions: K52Dimensions) {
    return {
        version: "K52-sketch-1", release: false, units: "mm", dimensions,
        coordinates: "Base panel UV in millimetres, origin upper left, X right, Y down. Not graded DXF.",
        zipper: { ...zipper, location: "center-front", openingMm: openingMm(dimensions.lengthMm), supplierSku: null },
        marks: layers.flatMap(art => {
            if (!art.mark) return [];
            const { tool, path, stamps } = art.mark;
            return [{ panel: parts[art.part].key, tool, warning: nearbyEdge(layout.pieces[art.part], art) ?? null,
                path: globalPoints(art, path), centers: globalPoints(art, stamps),
                ...(tool.kind === "distress" ? { texture: "fabric-wear-v2", preset: wearPreset(tool.preset) } : {}) }];
        }),
    };
}
