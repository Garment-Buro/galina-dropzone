import sharp from "sharp";
import {createHash} from "node:crypto";

// Preliminary profile: approval belongs to the printer operator, not to this digital QA.
export type DtfProfile = {id:string; dpi:number; lpi:number; release:false};
const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
function validate(profile:DtfProfile) {
    if(!profile.id||profile.release!==false||!Number.isInteger(profile.dpi)||profile.dpi<150||profile.dpi>600||
       !Number.isFinite(profile.lpi)||profile.lpi<10||profile.lpi>100)throw Error("Invalid or unapproved DTF QA profile");
    const cell=Math.round(profile.dpi/profile.lpi);
    if(cell<3||cell>60)throw Error("Unsupported screening cell");
    return cell;
}
export function clusterThresholds(cell:number) {
    const ordered=Array.from({length:cell*cell},(_,i)=>({i,dist:Math.pow(i%cell-(cell-1)/2,2)+Math.pow(Math.floor(i/cell)-(cell-1)/2,2)}));
    ordered.sort((a,b)=>a.dist-b.dist||a.i-b.i);
    const thresholds=new Float32Array(cell*cell);
    ordered.forEach(({i},rank)=>{thresholds[i]=(rank+.5)*255/ordered.length;});
    return thresholds;
}
export function alphaClusteredDots(input:Uint8Array,width:number,height:number,profile:DtfProfile) {
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||input.length!==width*height*4)throw Error("Expected RGBA bytes");
    const cell=validate(profile),thresholds=clusterThresholds(cell),output=Buffer.from(input);
    let unchangedOpaque=0,partial=0,printed=0;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const i=(y*width+x)*4+3,a=input[i];
        if(a===255){unchangedOpaque++;printed++;continue;}if(!a)continue;
        partial++;
        output[i]=a>=thresholds[(y%cell)*cell+(x%cell)]?255:0;
        if(output[i])printed++;
    }
    return {output,report:{cellPixels:cell,actualLpi:profile.dpi/cell,partialPixels:partial,opaquePixels:unchangedOpaque,printedPixels:printed}};
}
// Takes a flattened composition (already positioned and rotated in exact mm).
// Rasterize at final physical size first, then screen alpha and never rescale the output.
export async function makeDtfQaRaster(source:Uint8Array,widthMm:number,heightMm:number,profile:DtfProfile) {
    validate(profile);
    if(!Number.isFinite(widthMm)||!Number.isFinite(heightMm)||widthMm<=0||heightMm<=0||widthMm>1200||heightMm>1200)throw Error("Invalid physical bounds");
    const width=Math.max(1,Math.round(widthMm/25.4*profile.dpi)),height=Math.max(1,Math.round(heightMm/25.4*profile.dpi));
    if(width*height>32_000_000)throw Error("DTF QA raster exceeds pixel limit");
    const image=sharp(Buffer.from(source),{limitInputPixels:32_000_000,failOn:"error",density:profile.dpi});
    const {data,info}=await image.autoOrient().toColourspace("srgb").ensureAlpha()
        .resize(width,height,{fit:"fill"}).raw().toBuffer({resolveWithObject:true});
    if(info.channels!==4||info.width!==width||info.height!==height)throw Error("Unexpected raster shape");
    const {output,report}=alphaClusteredDots(data,width,height,profile);
    if(!report.printedPixels)throw Error("DTF QA output is empty");
    const png=await sharp(output,{raw:{width,height,channels:4}}).withMetadata({density:profile.dpi}).png().toBuffer();
    return {png,meta:{release:false as const,profileId:profile.id,dpi:profile.dpi,widthMm,heightMm,widthPixels:width,heightPixels:height,
        sourceSha256:hash(source),pngSha256:hash(png),...report}};
}
