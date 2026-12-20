import { drawArtwork, drawWrapped, parts, type Artwork, type PatternLayout, type Piece } from "./layout";

export type Mode = "all" | "piece" | "seam";
export type SeamSide = 1 | 2;
export type Point = { x: number; y: number };
export type View = Point & { zoom: number };
export type Guides = { x: boolean; y: boolean };
type Slot = Point & { piece: Piece };
export type Board = Point & { scale: number; slots: Slot[] };
type Handle = { kind: "rotate"; point: Point } | { kind: "scale"; point: Point; opposite: Point };
type BoardOptions = { part: number; mode: Mode; side: SeamSide; view: View; paper?: boolean };

export const initialView: View = { x: 0, y: 0, zoom: 1 };
const gap = 48;
const accent = "#a74d36";
const outlines = new WeakMap<Piece, Path2D>();
const shortLabels = [["Спинка"], ["Перед", "правый"], ["Перед", "левый"], ["Рукав", "правый"], ["Рукав", "левый"]];
const paperLabels = ["Спинка", "Правая", "Левая", "Правый рукав", "Левый рукав"];

function row(pieces: Piece[], indices: number[], y: number) {
    let x = 0;
    const height = Math.max(...indices.map((index) => pieces[index].size[1]));
    return indices.map((index) => {
        const piece = pieces[index];
        const slot = { piece, x, y: y + height - piece.size[1] };
        x += piece.size[0] + gap;
        return slot;
    });
}

export function makeBoard(width: number, height: number, pieces: Piece[], { part, mode, side, view, paper }: BoardOptions): Board {
    const indices = mode === "all" ? (paper ? [2, 1, 0] : [2, 0, 1]) : mode === "seam" ? (side === 2 ? [2, 0] : [0, 1]) : [part];
    const slots = row(pieces, indices, 0);
    const span = (items: Slot[]) => Math.max(...items.map(({ x, piece }) => x + piece.size[0]));
    const totalWidth = span(slots);
    const topHeight = Math.max(...slots.map(({ y, piece }) => y + piece.size[1]));
    const paddingX = mode === "piece" ? 68 : 34;
    const scaleFor = (clothHeight: number, labels: number) =>
        Math.max(.01, Math.min((width - paddingX) / totalWidth, (height - labels) / clothHeight));
    let fitted = scaleFor(topHeight, paper ? 42 : 48);
    if (mode === "all") {
        const sleeves = row(pieces, [4, 3], 0);
        const bottomHeight = Math.max(...sleeves.map(({ y, piece }) => y + piece.size[1]));
        fitted = scaleFor(topHeight + bottomHeight, paper ? 52 : 72);
        const inset = (totalWidth - span(sleeves)) / 2;
        const rowGap = 24 / fitted;
        if (paper) for (const slot of slots) slot.y += bottomHeight + rowGap;
        slots.push(...sleeves.map((slot) => ({ ...slot, x: slot.x + inset, y: slot.y + (paper ? 0 : topHeight + rowGap) })));
    }
    const totalHeight = Math.max(...slots.map(({ y, piece }) => y + piece.size[1]));
    const scale = fitted * view.zoom;
    return {
        slots, scale,
        x: (width - totalWidth * scale) / 2 + view.x,
        y: (height - totalHeight * scale) / 2 + view.y - 4,
    };
}

function localToBoard(art: Artwork, x: number, y: number): Point {
    const radians = art.angle * Math.PI / 180;
    return {
        x: art.x + x * Math.cos(radians) - y * Math.sin(radians),
        y: art.y + x * Math.sin(radians) + y * Math.cos(radians),
    };
}

export function artworkHandles(art: Artwork, scale: number): Handle[] {
    const rotate: Handle = { kind: "rotate", point: localToBoard(art, 0, -art.height / 2 - 22 / scale) };
    const corners = [[1, 1], [-1, -1], [1, -1], [-1, 1]];
    return [rotate, ...corners.map(([dx, dy]): Handle => ({
        kind: "scale",
        point: localToBoard(art, dx * art.width / 2, dy * art.height / 2),
        opposite: localToBoard(art, -dx * art.width / 2, -dy * art.height / 2),
    }))];
}

export function pieceAt(board: Board, point: Point, caption = false) {
    return board.slots.find(({ x, y, piece }) => {
        const px = point.x - x;
        const py = point.y - y;
        const labelSpace = caption ? 22 / board.scale : 0;
        if (px < 0 || px > piece.size[0] || py < 0 || py > piece.size[1] + labelSpace) return false;
        if (py > piece.size[1]) return true;
        let inside = false;
        const outline = piece.outline;
        for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
            const [ax, ay] = outline[i];
            const [bx, by] = outline[j];
            if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
        }
        return inside;
    });
}

function outlineFor(piece: Piece) {
    const cached = outlines.get(piece);
    if (cached) return cached;
    const path = new Path2D();
    piece.outline.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
    path.closePath();
    outlines.set(piece, path);
    return path;
}

export function paintBoard(
    canvas: HTMLCanvasElement, layout: PatternLayout, board: Board, activePart: number,
    layers: Artwork[], selected: Artwork | undefined, guides: Guides | null, mode: Mode, paper?: boolean,
) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const px = 1 / board.scale;
    ctx.translate(board.x, board.y);
    ctx.scale(board.scale, board.scale);

    for (const { piece, x, y } of board.slots) {
        const index = piece.index;
        const [pieceWidth, pieceHeight] = piece.size;
        const outline = outlineFor(piece);
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = paper ? "#e9e5e0" : "#363733";
        ctx.fill(outline);
        ctx.save();
        ctx.clip(outline);
        if (index < 3) {
            ctx.setLineDash([3 * px, 4 * px]);
            ctx.strokeStyle = paper ? "#a59f95" : "#ffffff49";
            ctx.lineWidth = px;
            ctx.beginPath();
            ctx.moveTo(pieceWidth / 2, 0);
            ctx.lineTo(pieceWidth / 2, pieceHeight);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        const seams = layout.seams.filter(({ target }) => target === index);
        for (const layer of layers) {
            if (layer.part === index) drawArtwork(ctx, layer);
            else if (layer.wrap) {
                const seam = seams.find(({ source }) => source === layer.part);
                if (seam) drawWrapped(ctx, layer, seam);
            }
        }
        ctx.restore();
        ctx.strokeStyle = index === activePart ? accent : paper ? "#66625e" : "#828480";
        ctx.lineWidth = (index === activePart ? 1.65 : .8) * px;
        ctx.stroke(outline);
        if (mode === "seam" || layers.some((layer) => layer.wrap &&
            (layer.part === index || seams.some(({ source }) => source === layer.part)))) {
            ctx.strokeStyle = mode === "seam" ? "#ffaf7b" : "#ffc19e";
            ctx.lineWidth = (mode === "seam" ? 2 : 1.25) * px;
            ctx.setLineDash([4 * px, 3 * px]);
            for (const seam of seams) {
                if (mode === "seam" && !board.slots.some(({ piece }) => piece.index === seam.source)) continue;
                ctx.beginPath();
                seam.points.forEach(([sx, sy], i) => i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy));
                ctx.stroke();
                if (mode === "seam") {
                    for (const mark of [0, Math.floor(seam.points.length / 2), seam.points.length - 1]) {
                        const [mx, my] = seam.points[mark];
                        ctx.beginPath();
                        ctx.arc(mx, my, 3.25 * px, 0, Math.PI * 2);
                        ctx.fillStyle = "#ffb180";
                        ctx.fill();
                    }
                }
            }
            ctx.setLineDash([]);
        }
        ctx.fillStyle = index === activePart ? "#803a2a" : "#50514a";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        if (mode !== "all" || pieceWidth * board.scale >= 27) {
            const labelSize = height < 180 ? 9 : 10;
            ctx.font = `600 ${labelSize * px}px system-ui`;
            const label = paper ? [paperLabels[index]] : pieceWidth * board.scale > 82 ? [parts[index].label] : shortLabels[index];
            label.forEach((line, i) => ctx.fillText(line, pieceWidth / 2, pieceHeight + (4 + (labelSize + 1) * i) * px));
        }
        ctx.restore();
    }

    const slot = selected && board.slots.find(({ piece }) => piece.index === selected.part);
    if (!selected || !slot) return;
    ctx.translate(slot.x, slot.y);
    ctx.lineWidth = px;
    ctx.strokeStyle = accent;
    if (guides?.x || guides?.y) {
        ctx.beginPath();
        if (guides.x) {
            ctx.moveTo(selected.x, 0);
            ctx.lineTo(selected.x, slot.piece.size[1]);
        }
        if (guides.y) {
            ctx.moveTo(0, selected.y);
            ctx.lineTo(slot.piece.size[0], selected.y);
        }
        ctx.stroke();
    }
    ctx.save();
    ctx.translate(selected.x, selected.y);
    ctx.rotate(selected.angle * Math.PI / 180);
    ctx.strokeStyle = "#272822";
    ctx.lineWidth = 2.5 * px;
    ctx.strokeRect(-selected.width / 2, -selected.height / 2, selected.width, selected.height);
    ctx.strokeStyle = "#fff8ef";
    ctx.lineWidth = px;
    ctx.strokeRect(-selected.width / 2, -selected.height / 2, selected.width, selected.height);
    ctx.beginPath();
    ctx.moveTo(0, -selected.height / 2);
    ctx.lineTo(0, -selected.height / 2 - 22 * px);
    ctx.stroke();
    ctx.restore();
    for (const { kind, point: { x, y } } of artworkHandles(selected, board.scale)) {
        ctx.beginPath();
        ctx.arc(x, y, (kind === "rotate" ? 5 : 4) * px, 0, 2 * Math.PI);
        ctx.fillStyle = kind === "rotate" ? "#b95840" : "#fff8ef";
        ctx.strokeStyle = "#38372f";
        ctx.fill();
        ctx.stroke();
    }
}
