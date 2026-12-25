import { caption, frontTop, hood, hoodWidth, inside, isFront, nearbyEdge, paintGuide, pocket } from "./schematic";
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
// Left and right fronts share a single camera target, but keep separate panel coordinates.
export const areaOf = (part: number) => part === 2 ? 1 : part;

export function areaView(width: number, height: number, board: Board, part: number): View {
    const slots = board.slots.filter(slot => areaOf(slot.piece.index) === areaOf(part));
    if (!slots.length || !width || !height) return initialView;
    const left = Math.min(...slots.map(s => s.x));
    const right = Math.max(...slots.map(s => s.x + s.piece.size[0]));
    const top = Math.min(...slots.map(s => s.y));
    const bottom = Math.max(...slots.map(s => s.y + s.piece.size[1]));
    const scale = Math.min((width - 22) / (right - left), (height - 22) / (bottom - top));
    const zoom = Math.max(1, Math.min(5, scale / board.scale));
    function offset(size: number, center: number) {
        const bound = size * (zoom - 1) / 2;
        return Math.max(-bound, Math.min(bound, (size / 2 - center) * zoom));
    }
    return {
        zoom,
        x: offset(width, board.x + (left + right) * board.scale / 2),
        y: offset(height, board.y + (top + bottom) * board.scale / 2),
    };
}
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
    if (paper && mode === "all") {
        // The two fronts meet at the zip. Left on screen is the wearer's right.
        const [back, right, left, sleeveR, sleeveL] = pieces;
        const bodyWidth = right.size[0] + left.size[0] + 14;
        const span = bodyWidth + 2 * (Math.max(sleeveR.size[0], sleeveL.size[0]) + 32);
        const inset = (span - bodyWidth) / 2;
        const below = frontTop + Math.max(right.size[1], left.size[1]) + gap;
        const h = below + back.size[1];
        const slots = [
            { x: 0, y: frontTop, piece: sleeveR },
            { x: span - sleeveL.size[0], y: frontTop, piece: sleeveL },
            { x: inset, y: frontTop, piece: right },
            { x: inset + right.size[0] + 14, y: frontTop, piece: left },
            { x: (span - back.size[0]) / 2, y: below, piece: back },
        ];
        const scale = Math.max(.01, Math.min((width - 20) / span, (height - 20) / h)) * view.zoom;
        return { slots, scale, x: (width - span * scale) / 2 + view.x, y: (height - h * scale) / 2 + view.y };
    }
    const indices = mode === "all" ? [2, 0, 1] : mode === "seam" ? (side === 2 ? [2, 0] : [0, 1]) : [part];
    const slots = row(pieces, indices, 0);
    const span = (items: Slot[]) => Math.max(...items.map(({ x, piece }) => x + piece.size[0]));
    const totalWidth = span(slots);
    const topHeight = Math.max(...slots.map(({ y, piece }) => y + piece.size[1]));
    const paddingX = mode === "piece" ? (paper ? 24 : 68) : 34;
    const scaleFor = (clothHeight: number, labels: number) =>
        Math.max(.01, Math.min((width - paddingX) / totalWidth, (height - labels) / clothHeight));
    let fitted = scaleFor(topHeight, paper ? (mode === "piece" ? 32 : 42) : 48);
    if (mode === "all") {
        const sleeves = row(pieces, [4, 3], 0);
        const bottomHeight = Math.max(...sleeves.map(({ y, piece }) => y + piece.size[1]));
        fitted = scaleFor(topHeight + bottomHeight, 72);
        const inset = (totalWidth - span(sleeves)) / 2;
        const rowGap = 24 / fitted;
        slots.push(...sleeves.map((slot) => ({ ...slot, x: slot.x + inset, y: slot.y + topHeight + rowGap })));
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

export function artworkHandles(art: Artwork, scale: number, withDelete = false): Handle[] {
    const rotate: Handle = { kind: "rotate", point: localToBoard(art, 0, -art.height / 2 - 22 / scale) };
    const corners = withDelete ? [[1, 1], [-1, -1], [-1, 1]] : [[1, 1], [-1, -1], [1, -1], [-1, 1]];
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
        return inside(piece.outline, { x: px, y: py });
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
    layers: Artwork[], selected: Artwork | undefined, guides: Guides | null, mode: Mode, paper?: boolean, reuseBacking=false,
) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (!reuseBacking&&(canvas.width !== w || canvas.height !== h)) {
        canvas.width = w;
        canvas.height = h;
    }
    const ctx = canvas.getContext("2d")!;
    // Refit geometry to the live viewport, without allocating a new bitmap
    // for every pixel of a sheet drag. CSS fills the current viewport.
    ctx.setTransform(canvas.width/width, 0, 0, canvas.height/height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const px = 1 / board.scale;
    if (paper) {
        const gap = 15 * Math.max(1, board.scale * 3);
        ctx.fillStyle = "#494f55";
        for (let x = board.x % gap; x < width; x += gap) {
            for (let y = board.y % gap; y < height; y += gap) ctx.fillRect(x, y, 1.15, 1.15);
        }
        ctx.fillStyle = "#747a80";
        for (let i = 0; i < Math.max(width, height); i += 9) {
            ctx.fillRect(i, 0, 1, i % 36 ? 3 : 6);
            ctx.fillRect(0, i, i % 36 ? 3 : 6, 1);
        }
    }
    ctx.translate(board.x, board.y);
    ctx.scale(board.scale, board.scale);

    const middle = board.slots.find(({ piece }) => piece.index === 1);
    const center = middle ? middle.x + middle.piece.size[0] + 7 : 0;
    if (paper && mode === "all") {
        ctx.save();
        ctx.translate(center - hoodWidth / 2, 0);
        paintGuide(ctx, hood, px);
        caption(ctx, "Капюшон", hoodWidth / 2, 190, px, 558);
        ctx.restore();
    }
    for (const { piece, x, y } of board.slots) {
        const index = piece.index;
        const [pieceWidth, pieceHeight] = piece.size;
        const outline = outlineFor(piece);
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = paper ? "#393f45" : "#363733";
        ctx.fill(outline);
        ctx.save();
        ctx.clip(outline);
        if (paper) {
            ctx.strokeStyle = "#a1a8b0";
            ctx.lineWidth = 4.5 * px;
            ctx.stroke(outline);
            ctx.lineWidth = 3.2 * px;
            ctx.strokeStyle = "#393f45";
            ctx.stroke(outline);
        }
        if (paper ? index === 0 || index > 2 : index < 3) {
            ctx.setLineDash([3 * px, 4 * px]);
            ctx.strokeStyle = paper ? "#8f969d" : "#ffffff49";
            ctx.lineWidth = px;
            ctx.beginPath();
            ctx.moveTo(pieceWidth / 2, 0);
            ctx.lineTo(pieceWidth / 2, pieceHeight);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        const warning = paper && selected?.part === index && nearbyEdge(piece, selected);
        if (paper && isFront(piece)) {
            paintGuide(ctx, pocket(piece), px, warning === "Карман");
            const zip = index === 1 ? pieceWidth - 6 : 6;
            ctx.fillStyle = warning === "Молния" ? "#ffb17a" : "#979fa8";
            ctx.fillRect(zip - 4, 0, 8, pieceHeight);
            // Clip sketch ink behind the pocket and tape. The outer clip is still the sewn contour.
            const visible = new Path2D();
            visible.rect(0, 0, pieceWidth, pieceHeight);
            pocket(piece).forEach(([x, y], i) => i ? visible.lineTo(x, y) : visible.moveTo(x, y));
            visible.closePath();
            ctx.clip(visible, "evenodd");
            ctx.beginPath();
            ctx.rect(index === 1 ? 0 : 10, 0, pieceWidth - 10, pieceHeight);
            ctx.clip();
        }
        if (paper && mode === "all" && !isFront(piece)) {
            caption(ctx, index === 0 ? "Спинка" : "Рукав", pieceWidth / 2, pieceHeight * .42, px, pieceWidth * .66);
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
        ctx.strokeStyle = warning === "Шов" ? "#ffb17a" : paper ? (index === activePart && guides ? "#ffdb63" : "#dae1e6") :
            index === activePart ? accent : "#828480";
        ctx.lineWidth = (index === activePart && !paper ? 1.65 : .9) * px;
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
        ctx.fillStyle = paper ? "#e4e6e9" : index === activePart ? "#803a2a" : "#50514a";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        if (mode !== "all" || (!paper && pieceWidth * board.scale >= 27)) {
            const labelSize = height < 180 ? 9 : 10;
            ctx.font = `600 ${labelSize * px}px system-ui`;
            const label = paper ? [paperLabels[index]] : pieceWidth * board.scale > 82 ? [parts[index].label] : shortLabels[index];
            label.forEach((line, i) => ctx.fillText(line, pieceWidth / 2, pieceHeight + (4 + (labelSize + 1) * i) * px));
        }
        ctx.restore();
    }

    if (paper && mode === "all") {
        caption(ctx, "Перед", center, frontTop + 143, px, 450);
        caption(ctx, "Карман", center, frontTop + 641, px, 365);
    }
    const slot = selected && board.slots.find(({ piece }) => piece.index === selected.part);
    if (!selected || !slot) return;
    ctx.translate(slot.x, slot.y);
    ctx.lineWidth = px;
    ctx.strokeStyle = paper ? "#ffdb63" : accent;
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
    if (selected.mark) {
        ctx.strokeStyle = "#ffdb63";
        ctx.lineWidth = px;
        ctx.setLineDash([4*px, 3*px]);
        ctx.strokeRect(-selected.width/2 - 4*px, -selected.height/2 - 4*px, selected.width + 8*px, selected.height + 8*px);
        ctx.restore();
        return;
    }
    const compact = paper && Math.min(selected.width, selected.height) * board.scale < 16;
    ctx.strokeStyle = "#272822";
    ctx.lineWidth = (compact ? 1.25 : 2.5) * px;
    ctx.strokeRect(-selected.width / 2, -selected.height / 2, selected.width, selected.height);
    ctx.strokeStyle = "#fff8ef";
    ctx.lineWidth = px;
    ctx.strokeRect(-selected.width / 2, -selected.height / 2, selected.width, selected.height);
    ctx.beginPath();
    ctx.moveTo(0, -selected.height / 2);
    ctx.lineTo(0, -selected.height / 2 - 22 * px);
    ctx.stroke();
    ctx.restore();
    for (const { kind, point: { x, y } } of artworkHandles(selected, board.scale, Boolean(paper && selected.printSource))) {
        ctx.beginPath();
        ctx.arc(x, y, (kind === "rotate" ? 5 : compact ? 2.4 : 4) * px, 0, 2 * Math.PI);
        ctx.fillStyle = paper ? "#ffdb63" : kind === "rotate" ? "#b95840" : "#fff8ef";
        ctx.strokeStyle = "#38372f";
        ctx.fill();
        ctx.stroke();
    }
}
