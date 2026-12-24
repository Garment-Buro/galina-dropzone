import { wearMaskData, wearMaskSize } from "./distress-mask-data";
import type { Point } from "./board";

export const wearPresets = [
    { id: "fade", name: "Выцветание", periodMm: 105 },
    { id: "abrasion", name: "Потёртость", periodMm: 79 },
    { id: "rough", name: "Грубый дистресс", periodMm: 91 },
] as const;
export type WearPreset = typeof wearPresets[number]["id"];
export const wearPreset = (preset?: WearPreset): WearPreset => wearPresets.some(p => p.id === preset) ? preset! : "abrasion";

const cache = new Map<WearPreset, HTMLCanvasElement>();
let stamp: HTMLCanvasElement | null = null;
export function softDistressStamp() {
    if (stamp) return stamp;
    stamp = document.createElement("canvas");
    stamp.width = stamp.height = 128;
    const c = stamp.getContext("2d")!;
    const falloff = c.createRadialGradient(64,64,0,64,64,64);
    falloff.addColorStop(0,"#fff");
    falloff.addColorStop(.24,"#fffffff2");
    falloff.addColorStop(.52,"#ffffffa6");
    falloff.addColorStop(.76,"#ffffff35");
    falloff.addColorStop(1,"#ffffff00");
    c.fillStyle=falloff;
    c.fillRect(0,0,128,128);
    return stamp;
}

function fabricTile(preset: WearPreset) {
    const cached=cache.get(preset);
    if(cached)return cached;
    const n=wearMaskSize;
    const data=atob(wearMaskData[preset]);
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=n;
    const ctx=canvas.getContext("2d")!;
    const image=ctx.createImageData(n,n);
    // Blend only the edges, instead of mirroring prominent scratches into X's.
    const blendEdge = (position:number) => {
        const d=Math.min(position,n-1-position);
        const t=Math.max(0,1-d/12);
        return .5*t*t;
    };
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
        const wx=blendEdge(x), wy=blendEdge(y), mx=n-1-x,my=n-1-y;
        const at=(a:number,b:number)=>data.charCodeAt(b*n+a);
        const alpha=at(x,y)*(1-wx)*(1-wy)+at(mx,y)*wx*(1-wy)+at(x,my)*(1-wx)*wy+at(mx,my)*wx*wy;
        const i=(y*n+x)*4;
        image.data[i]=image.data[i+1]=image.data[i+2]=190;
        image.data[i+3]=alpha;
    }
    ctx.putImageData(image,0,0);
    cache.set(preset,canvas);
    return canvas;
}

export function distressPattern(ctx: CanvasRenderingContext2D,preset: WearPreset,anchor: Point) {
    const tile=fabricTile(preset);
    const period=wearPresets.find(x=>x.id===preset)!.periodMm;
    const scale=period/tile.width;
    const pattern=ctx.createPattern(tile,"repeat")!;
    // Stable across preview regeneration and stroke boundaries.
    pattern.setTransform(new DOMMatrix([scale,0,0,scale,-anchor.x,-anchor.y]));
    return pattern;
}
