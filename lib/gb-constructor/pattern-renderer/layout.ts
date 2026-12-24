export const parts = [
    { key: "Back", label: "Спинка", short: "Спинка" },
    { key: "Front_R", label: "Правый перед", short: "Правый перед" },
    { key: "Front_L", label: "Левый перед", short: "Левый перед" },
    { key: "Sleeve_1", label: "Правый рукав", short: "Правый рукав" },
    { key: "Sleeve_2", label: "Левый рукав", short: "Левый рукав" },
] as const;

export type Piece = { index: number; size: [number, number]; outline: [number, number][] };
export type Seam = {
    target: number;
    source: number;
    sign: number;
    points: [targetX: number, targetY: number, sourceX: number, sourceY: number][];
};
export type PatternLayout = { pieces: Piece[]; seams: Seam[] };
// Preview-only values are intentionally separate from K52Selection.
export type K52FabricPreview = {
    color: string | null;
    relief: number;
    finish: "base" | "wash" | "brushed" | "vintage";
    weight: 320 | 400 | 460;
    cotton: 80 | 100;
};
export type Artwork = {
    id: string;
    name: string;
    image: HTMLCanvasElement;
    part: number;
    x: number;
    y: number;
    width: number;
    height: number;
    angle: number;
    wrap: boolean;
    placement?: "cad";
    text?: string;
    catalogId?: string;
    priceBaseMm?: number;
    printSource?: import("./print-preflight").PrintSource;
    mark?: import("./finishing").Mark;
};

export const MAX_LAYERS = 8;
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export async function loadPatternLayout(signal: AbortSignal): Promise<PatternLayout> {
    const root = "/gb-constructor/k52-preview/";
    const get = async (name: string) => {
        const response = await fetch(root + name, { signal });
        if (!response.ok) throw new Error("Не удалось загрузить лекала.");
        return response.json();
    };
    const [panels, seams] = await Promise.all([get("panels.json"), get("side-seams.json")]);
    return { pieces: parts.map(({ key }) => panels[key]), seams };
}

export function textImage(text: string) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.font = "800 112px Arial";
    canvas.width = Math.ceil(ctx.measureText(text).width) + 32;
    canvas.height = 156;
    ctx.font = "800 112px Arial";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f4ece1";
    ctx.fillText(text, 16, 86);
    return canvas;
}

export async function fileImage(file: File) {
    const url = URL.createObjectURL(file);
    try {
        return await artworkImage(url);
    } finally {
        URL.revokeObjectURL(url);
    }
}

export async function artworkImage(url: string) {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 960 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
}

export function testImage() {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 300;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#e2512f";
    ctx.fillRect(0, 0, 480, 300);
    ctx.strokeStyle = "#f9e3ce";
    ctx.lineWidth = 9;
    for (let x = -300; x < 530; x += 53) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 190, 300);
        ctx.stroke();
    }
    return canvas;
}

export function insideArtwork(layer: Artwork, x: number, y: number) {
    const angle = layer.angle * Math.PI / 180;
    const dx = x - layer.x;
    const dy = y - layer.y;
    return Math.abs(Math.cos(angle) * dx + Math.sin(angle) * dy) <= layer.width / 2 &&
        Math.abs(-Math.sin(angle) * dx + Math.cos(angle) * dy) <= layer.height / 2;
}

export function drawArtwork(ctx: CanvasRenderingContext2D, art: Artwork) {
    ctx.save();
    ctx.translate(art.x, art.y);
    ctx.rotate(art.angle * Math.PI / 180);
    ctx.drawImage(art.image, -art.width / 2, -art.height / 2, art.width, art.height);
    ctx.restore();
}

export function drawWrapped(ctx: CanvasRenderingContext2D, art: Artwork, seam: Seam) {
    const radius = Math.hypot(art.width, art.height) / 2;
    for (let i = 1; i < seam.points.length; i++) {
        const [tx, ty, sx, sy] = seam.points[i - 1];
        const [nextX, nextY, nextSourceX, nextSourceY] = seam.points[i];
        if (nextSourceY < art.y - radius || sy > art.y + radius) continue;

        const dy = nextY - ty;
        const vertical = dy / (nextSourceY - sy);
        const shear = ((nextX - tx) - seam.sign * (nextSourceX - sx)) / (nextSourceY - sy);
        ctx.save();
        ctx.beginPath();
        ctx.rect(-1000, ty, 3000, dy);
        ctx.clip();
        ctx.transform(seam.sign, 0, shear, vertical, tx - seam.sign * sx - shear * sy, ty - vertical * sy);
        drawArtwork(ctx, art);
        ctx.restore();
    }
}
