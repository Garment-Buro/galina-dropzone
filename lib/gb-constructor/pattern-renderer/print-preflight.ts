import type {PrintTexture} from "./print-textures";
export type PrintPixels = { width: number; height: number };
export type PrintSource = {
    original: HTMLCanvasElement;
    pixels: PrintPixels;
    mask?: HTMLCanvasElement;
    texture?: PrintTexture;
    textureScale?: number;
    texturePreviewMask?: HTMLCanvasElement;
    file?: File;
    url?: string;
};
export type PrintQuality = { level: "good" | "warn" | "bad" | "unknown"; dpi: number | null; label: string; detail: string; semi: number; empty: boolean };

export function copyCanvas(canvas: HTMLCanvasElement) {
    const out = document.createElement("canvas");
    out.width = canvas.width; out.height = canvas.height;
    out.getContext("2d")!.drawImage(canvas, 0, 0);
    return out;
}
export function blankMask(original: HTMLCanvasElement) {
    const out = document.createElement("canvas");
    out.width = original.width; out.height = original.height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height);
    return out;
}
export function applyMask(original: HTMLCanvasElement, mask: HTMLCanvasElement) {
    const result = copyCanvas(original);
    const ctx = result.getContext("2d")!;
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(mask, 0, 0, result.width, result.height);
    return result;
}
export async function inspectPrintSource(url: string, file?: File): Promise<PrintSource> {
    const image = new Image();
    image.src = url;
    await image.decode();
    const pixels = {width:image.naturalWidth,height:image.naturalHeight};
    if (!pixels.width || !pixels.height || pixels.width * pixels.height > 32_000_000) throw Error("Image dimensions unsupported");
    // Working preview; keep original File/URL and dimensions for full-resolution output.
    const scale = Math.min(1, 960 / Math.max(pixels.width,pixels.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(pixels.width*scale));
    canvas.height = Math.max(1, Math.round(pixels.height*scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return {original: canvas, pixels, ...(file ? {file} : {url})};
}
export async function readPrintFile(file: File) {
    const url = URL.createObjectURL(file);
    try { return await inspectPrintSource(url,file); }
    finally { URL.revokeObjectURL(url); }
}
const cache = new WeakMap<HTMLCanvasElement,{semi:number;empty:boolean}>();
export function pixelStats(image: HTMLCanvasElement) {
    const old = cache.get(image); if (old) return old;
    let opaque = 0, semi = 0;
    const {data} = image.getContext("2d")!.getImageData(0,0,image.width,image.height);
    for(let i=3;i<data.length;i+=4) if(data[i]) { opaque++; if(data[i]<255)semi++; }
    const value={semi: opaque ? semi / opaque : 0, empty:!opaque};
    cache.set(image,value); return value;
}
export function printQuality(image:HTMLCanvasElement, pixels:PrintPixels|undefined,widthMm:number,heightMm:number):PrintQuality {
    let stats:{semi:number;empty:boolean};
    try { stats=pixelStats(image); } catch {return {level:"unknown",dpi:null,label:"Не удалось проверить",detail:"Попробуйте выбрать изображение снова.",semi:0,empty:false};}
    if(stats.empty)return {level:"bad",dpi:null,label:"Пустой принт",detail:"Восстановите хотя бы часть изображения.",...stats};
    if(!pixels || widthMm<=0 || heightMm<=0)return {level:"unknown",dpi:null,label:"Размер не проверен",detail:"Нужен исходный размер изображения.",...stats};
    const dpi=Math.floor(Math.min(pixels.width*25.4/widthMm,pixels.height*25.4/heightMm));
    const level=dpi<150?"bad":dpi<250?"warn":"good";
    return {level,dpi,label:level==="bad"?"Низкое разрешение":level==="warn"?"Возможна потеря чёткости":"Разрешение достаточное",
      detail:level==="bad"?"Уменьшите принт или выберите более чёткий исходник.":level==="warn"?"На ткани мелкие детали могут быть менее чёткими.":"Исходное разрешение подходит для выбранного размера.",...stats};
}
// Remove only a connected area around the chosen color, not identical colors inside isolated elements.
export function connectedColorCut(source: HTMLCanvasElement, mask: HTMLCanvasElement, tolerance: number, seed?: {x:number;y:number}) {
    const w=source.width,h=source.height,n=w*h;
    const ctx=mask.getContext("2d")!;
    const src=source.getContext("2d")!.getImageData(0,0,w,h).data;
    const dst=ctx.getImageData(0,0,w,h);
    const corners=[0,w-1,(h-1)*w,n-1];
    const start=seed ? Math.max(0,Math.min(n-1,Math.floor(seed.y)*w+Math.floor(seed.x))) : 0;
    const r=src[start*4],g=src[start*4+1],b=src[start*4+2];
    const delta=(i:number)=>Math.hypot(src[4*i]-r,src[4*i+1]-g,src[4*i+2]-b);
    const limit=tolerance*4.42;
    if(!seed && (!corners.every(i=>src[4*i+3]>230&&delta(i)<=Math.max(14,limit)))) return {ok:false,changed:0};
    const seen=new Uint8Array(n),q=new Int32Array(n);let head=0,tail=0,changed=0;
    const enqueue=(i:number)=>{if(seen[i])return;seen[i]=1;
        if(src[i*4+3]===0||delta(i)<=limit){q[tail++]=i;}};
    if(seed)enqueue(start);
    else {for(let x=0;x<w;x++){enqueue(x);enqueue((h-1)*w+x);}for(let y=0;y<h;y++){enqueue(y*w);enqueue(y*w+w-1);}}
    while(head<tail){const i=q[head++];if(dst.data[i*4+3]){dst.data[i*4+3]=0;changed++;}
        const x=i%w,y=Math.floor(i/w);if(x>0)enqueue(i-1);if(x<w-1)enqueue(i+1);if(y>0)enqueue(i-w);if(y<h-1)enqueue(i+w);}
    if(changed)ctx.putImageData(dst,0,0);
    return {ok:true,changed};
}
export function cleanFaintAlpha(source:HTMLCanvasElement,mask:HTMLCanvasElement,threshold:number) {
    const w=source.width,h=source.height,ctx=mask.getContext("2d")!;
    const s=source.getContext("2d")!.getImageData(0,0,w,h).data,m=ctx.getImageData(0,0,w,h);
    let changed=0;for(let i=3;i<s.length;i+=4){const a=s[i]*m.data[i]/255;if(a>0&&a<threshold){m.data[i]=0;changed++;}}
    if(changed)ctx.putImageData(m,0,0);return changed;
}

// Recalculate one connected selection against the exact pre-operation mask.
// Tolerance = distance in RGB space, hardness = transition at the selection edge,
// strength = amount removed. No operation changes the source RGB.
export function adjustableColorCut(source: HTMLCanvasElement, base: HTMLCanvasElement, seed: {x:number;y:number}, tolerance:number, hardness:number, strength:number) {
    const w=source.width,h=source.height,n=w*h;
    const src=source.getContext("2d")!.getImageData(0,0,w,h).data;
    const output=copyCanvas(base),ctx=output.getContext("2d")!,dst=ctx.getImageData(0,0,w,h);
    const x0=Math.max(0,Math.min(w-1,Math.floor(seed.x))),y0=Math.max(0,Math.min(h-1,Math.floor(seed.y))),start=y0*w+x0;
    const r=src[start*4],g=src[start*4+1],b=src[start*4+2];
    const limit=Math.max(1,tolerance*4.42),limit2=limit*limit;
    const inner=limit*Math.max(0,Math.min(1,hardness/100)), power=Math.max(0,Math.min(1,strength/100));
    const seen=new Uint8Array(n),q=new Int32Array(n);let head=0,tail=0,changed=0;
    const distance2=(i:number)=>{const a=src[4*i]-r,c=src[4*i+1]-g,d=src[4*i+2]-b;return a*a+c*c+d*d;};
    const enqueue=(i:number)=>{if(seen[i])return;seen[i]=1;
        if(!src[i*4+3]||distance2(i)<=limit2)q[tail++]=i;};
    enqueue(start);
    while(head<tail){
        const i=q[head++],x=i%w,y=Math.floor(i/w),i4=4*i+3;
        const d=Math.sqrt(distance2(i));
        const edge=inner>=limit||d<=inner?1:Math.max(0,(limit-d)/(limit-inner));
        const alpha=Math.round(dst.data[i4]*(1-power*edge));
        if(alpha!==dst.data[i4]){dst.data[i4]=alpha;changed++;}
        if(x>0)enqueue(i-1);if(x<w-1)enqueue(i+1);if(y>0)enqueue(i-w);if(y<h-1)enqueue(i+w);
    }
    ctx.putImageData(dst,0,0);
    return {mask:output,changed};
}
export function hasUniformPrintBorder(source:HTMLCanvasElement){
    const w=source.width,h=source.height,d=source.getContext("2d")!.getImageData(0,0,w,h).data;
    const r=d[0],g=d[1],b=d[2];let hits=0,total=0;
    for(let i=0;i<=24;i++){
        const x=Math.round(i*(w-1)/24),y=Math.round(i*(h-1)/24);
        for(const pixel of [x,(h-1)*w+x,y*w,y*w+w-1]){
            const j=pixel*4;total++;
            if(d[j+3]>230&&Math.hypot(d[j]-r,d[j+1]-g,d[j+2]-b)<=34)hits++;
        }
    }
    return hits/total>=.92;
}
export function hasTransparentBackground(source:HTMLCanvasElement) {
    const w=source.width,h=source.height,d=source.getContext("2d")!.getImageData(0,0,w,h).data;
    // Do not automatically damage already-cut graphics. Check transparent exterior.
    let clear=0;
    for(let x=0;x<w;x++){if(d[x*4+3]<8)clear++;if(d[((h-1)*w+x)*4+3]<8)clear++;}
    for(let y=0;y<h;y++){if(d[y*w*4+3]<8)clear++;if(d[(y*w+w-1)*4+3]<8)clear++;}
    return clear/(2*(w+h))>.15;
}
export async function segmentPrintMask(source:HTMLCanvasElement,base:HTMLCanvasElement,signal:AbortSignal){
    const blob=await new Promise<Blob>((resolve,reject)=>source.toBlob(b=>b?resolve(b):reject(Error("PNG")),"image/png"));
    const res=await fetch("/api/k52/print-mask",{method:"POST",headers:{"Content-Type":"image/png"},body:blob,signal,cache:"no-store"});
    if(!res.ok)throw Error("Segmentation unavailable "+res.status);
    const url=URL.createObjectURL(await res.blob());
    try{
        const image=new Image();image.src=url;await image.decode();
        if(image.naturalWidth!==source.width||image.naturalHeight!==source.height)throw Error("Mask dimensions");
        const output=copyCanvas(base),ctx=output.getContext("2d")!;
        const tmp=document.createElement("canvas");tmp.width=source.width;tmp.height=source.height;
        const t=tmp.getContext("2d")!;t.drawImage(image,0,0);
        const data=t.getImageData(0,0,tmp.width,tmp.height).data,m=ctx.getImageData(0,0,tmp.width,tmp.height);
        let changed=0,remaining=0;
        for(let i=3;i<m.data.length;i+=4){const a=Math.round(m.data[i]*data[i-3]/255);if(a!==m.data[i])changed++;m.data[i]=a;if(a>32)remaining++;}
        if(!remaining||remaining<tmp.width*tmp.height*.002)throw Error("Empty prediction");
        ctx.putImageData(m,0,0);return {mask:output,changed};
    }finally{URL.revokeObjectURL(url);}
}
