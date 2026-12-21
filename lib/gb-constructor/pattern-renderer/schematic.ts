import type { Artwork, Piece } from "./layout";
import type { Point } from "./board";

// Guide contours only. Hood_1 and Pocket_R/L have panel index -1 in panel-uv.bin.
// Hood follows the fixed outer DXF contour, pockets follow front reference lines 180–195.
export const hood: [number, number][] = [
    [494,4],[116,3],[69,20],[36,45],[13,84],[2,129],[4,340],[73,349],[225,409],
    [304,420],[382,409],[543,348],[604,342],[608,131],[597,85],[574,46],[541,21],
];
export const hoodWidth = 609;
export const frontTop = 460;
const pocketEdge = [[0,500],[127,500],[137,533.5],[153.6,579.5],[173.6,624.1],[192.6,660.6],[172.4,736],[0,736]];
export const pocket = (piece: Piece): [number, number][] =>
    pocketEdge.map(([x, y]) => [piece.index === 1 ? piece.size[0] - x : x, y]);
export const isFront = (piece: Piece) => piece.index === 1 || piece.index === 2;

export function inside(outline: [number, number][], { x, y }: Point) {
    let hit = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [ax, ay] = outline[i], [bx, by] = outline[j];
        if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) hit = !hit;
    }
    return hit;
}

// Intersect each edge with the expanded, rotated artwork bounds, including concave armholes.
// The 10 mm halo is an editor hint, not a production allowance.
export function nearbyEdge(piece: Piece, art: Artwork) {
    const angle = art.angle * Math.PI / 180;
    const c = Math.cos(angle), s = Math.sin(angle);
    const w = art.width / 2 + 10, h = art.height / 2 + 10;
    function crosses(outline: [number, number][]) {
        let [x, y] = outline[outline.length - 1];
        let u = (x - art.x) * c + (y - art.y) * s, v = (y - art.y) * c - (x - art.x) * s;
        for ([x, y] of outline) {
            const a = (x - art.x) * c + (y - art.y) * s, b = (y - art.y) * c - (x - art.x) * s;
            if (Math.min(u,a) <= w && Math.max(u,a) >= -w && Math.min(v,b) <= h && Math.max(v,b) >= -h &&
                Math.abs(u*b - v*a) <= w*Math.abs(v-b) + h*Math.abs(u-a)) return true;
            u = a;
            v = b;
        }
        return false;
    }
    if (isFront(piece)) {
        const distance = piece.index === 1 ? piece.size[0] - art.x : art.x;
        if (distance <= w * Math.abs(c) + h * Math.abs(s) + 6) return "Молния";
        const edge = pocket(piece);
        if (inside(edge, art) || crosses(edge)) return "Карман";
    }
    if (!inside(piece.outline, art) || crosses(piece.outline)) return "Шов";
}

export function paintGuide(ctx: CanvasRenderingContext2D, points: [number, number][], px: number, warning = false) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = "#495059";
    ctx.fill();
    ctx.lineWidth = px;
    ctx.strokeStyle = warning ? "#ffb17a" : "#c0cad2";
    ctx.stroke();
}

export function caption(ctx: CanvasRenderingContext2D, title: string, x: number, y: number, px: number, span: number) {
    ctx.font = `550 ${Math.min(13, Math.max(9, 78 / px)) * px}px system-ui`;
    ctx.fillStyle = "rgba(246,249,255,.66)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(title, x, y, span);
}
