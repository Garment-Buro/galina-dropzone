import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { k52PrintHeightMm, k52QaPrintPanels, type K52QaPrintPanel, type K52QaPrintPreview, type K52QaPng } from "@/lib/gb-constructor/k52-dimensions";
import { qaPngOriginal } from "./design-originals";
import { RequestError } from "./errors";
import type { QaPrintMeta } from "@/lib/production/qa-cut-types";

export const qaBackPrintId="k52-qa-back-80x50-v1" as const;
const hash=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
const WIDTH=80,HEIGHT=50,QA_EDGE_MM=8;
const ART='<rect width="80" height="50" fill="#ec633d"/><path d="M5 5h70v40H5zM10 40L30 10M30 40L50 10M50 40L70 10" fill="none" stroke="#fff" stroke-width="1"/>';
const SVG='<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="50mm" viewBox="0 0 80 50">'+ART+
    '<text x="40" y="24" text-anchor="middle" fill="#171717" font-size="5">K52 QA ONLY</text>'+
    '<text x="40" y="31" text-anchor="middle" fill="#171717" font-size="3">RELEASE=false / DO NOT CUT</text></svg>';
type Pt=[number,number];
const reject=(message:string)=>new RequestError(message,422);
const invalid=()=>reject("Не удалось подтвердить координаты детали в архивном DXF.");

function readSeam(bytes:Uint8Array,panel:K52QaPrintPanel):Pt[] {
    const lines=Buffer.from(bytes).toString("utf8").replace(/\r/g,"").split("\n");
    if (lines.at(-1)==="") lines.pop();
    if (lines.length%2) throw invalid();
    const pairs = [];
    for(let i=0;i<lines.length;i+=2) pairs.push([Number(lines[i].trim()),lines[i+1].trim()] as const);
    const scale=pairs.findIndex(([code,value])=>code===9 && value==="$INSUNITS");
    if(scale<0 || pairs[scale+1]?.[0]!==70 || pairs[scale+1]?.[1]!=="4") throw invalid();
    const entityStart=pairs.findIndex(([code,value])=>code===2 && value==="ENTITIES");
    if(entityStart<0) throw invalid();
    let found:Pt[]|undefined;
    for(let i=entityStart+1;i<pairs.length;){
        if(pairs[i][0]===0 && pairs[i][1]==="ENDSEC") break;
        if(pairs[i][0]!==0 || pairs[i][1]!=="LWPOLYLINE"){i++;continue;}
        let j=i+1;
        while(j<pairs.length&&pairs[j][0]!==0) j++;
        const tags=pairs.slice(i+1,j); i=j;
        if(!tags.some(([code,value])=>code===8&&value===`${panel}_seam`))continue;
        if(found || !(Number(tags.find(([c])=>c===70)?.[1])&1) ||
            tags.some(([code,value])=>code===42&&Number(value)!==0)) throw invalid();
        const pts:Pt[]=[];
        let x:number|undefined;
        for(const [code,value] of tags) {
            if(code===10) { if(x!==undefined)throw invalid(); x=Number(value); }
            if(code===20) {
                if(x===undefined || !Number.isFinite(x) || !Number.isFinite(Number(value)))throw invalid();
                pts.push([x,Number(value)]);x=undefined;
            }
        }
        if(x!==undefined || pts.length<3 || pts.length!==Number(tags.find(([c])=>c===90)?.[1]))throw invalid();
        found=pts;
    }
    if(!found)throw invalid();
    return found;
}
function inside([x,y]:Pt, polygon:Pt[]) {
    let inPolygon=false;
    for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
        const [ax,ay]=polygon[i], [bx,by]=polygon[j];
        if((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax)inPolygon=!inPolygon;
    }
    return inPolygon;
}
function pointDistance(p:Pt,a:Pt,b:Pt) {
    const [dx,dy]=[b[0]-a[0],b[1]-a[1]];
    const d=dx*dx+dy*dy;
    const t=d ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d)) : 0;
    return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
}
function crosses(a:Pt,b:Pt,c:Pt,d:Pt) {
    const side=(p:Pt,q:Pt,r:Pt)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
    return side(a,b,c)*side(a,b,d)<0&&side(c,d,a)*side(c,d,b)<0;
}
function placeOnPanel(dxf:Uint8Array,panel:K52QaPrintPanel,width:number,height:number,x:number,y:number) {
    const xDirection=k52QaPrintPanels[panel].rotationToDxfDeg === 180 ? -1 : 1;
    const yDirection=-xDirection;
    const upright=readSeam(dxf,panel).map(([dx,dy])=>[xDirection*dx,yDirection*dy]);
    const xs=upright.map(p=>p[0]),ys=upright.map(p=>p[1]);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys);
    const centerX=(minX+maxX)/2;
    const polygon:Pt[]=upright.map(([px,py])=>[px-centerX,py-minY]);
    const center:Pt=[xDirection*(centerX+x),yDirection*(minY+y)];
    const rectangle:Pt[]=[[x-width/2,y-height/2],[x+width/2,y-height/2],[x+width/2,y+height/2],[x-width/2,y+height/2]];
    if(!rectangle.every(p=>inside(p,polygon)))throw reject("Учебный принт не помещается в выбранном месте детали.");
    let clearance=Infinity;
    for(let i=0;i<polygon.length;i++)for(let j=0;j<4;j++){
        const a=polygon[i],b=polygon[(i+1)%polygon.length],c=rectangle[j],d=rectangle[(j+1)%4];
        if(crosses(a,b,c,d)) throw reject("Пробный принт пересекает линию шва детали.");
        clearance=Math.min(clearance,pointDistance(a,c,d),pointDistance(b,c,d),pointDistance(c,a,b),pointDistance(d,a,b));
    }
    if(clearance<QA_EDGE_MM)throw reject("Пробный принт не проходит защитный отступ QA 8 мм от шва. Это не производственный допуск.");
    return {polygon,center,clearance,halfWidth:(maxX-minX)/2,panelHeight:Math.max(...ys)-minY};
}
export function prepareQaBackPrint(dxf:Uint8Array,revision:string,calculationId:string) {
    const {center,clearance}=placeOnPanel(dxf,"back",WIDTH,HEIGHT,60,450);
    const bytes=Buffer.from(SVG);
    const metadata:QaPrintMeta={fixtureId:qaBackPrintId,artworkSha256:hash(ART),svgSha256:hash(bytes),dxfSha256:hash(dxf),
        panel:"back",widthMm:WIDTH,heightMm:HEIGHT,centerMm:center,minClearanceMm:clearance,keepoutQaMm:QA_EDGE_MM,revision,calculationId,
        filename:"K52-QA-BACK-80x50-DO-NOT-CUT.svg",release:false};
    return {metadata,bytes};
}

export async function prepareQaPngPrint(dxf:Uint8Array,revision:string,calculationId:string,selection:K52QaPng,owner:string) {
    const original=qaPngOriginal(selection.originalId,owner);
    const {panel="back",widthMm,heightMm,xFromCenterMm,downFromTopMm}=selection;
    const rotationToDxfDeg=k52QaPrintPanels[panel].rotationToDxfDeg;
    if (original.format !== "png" || hash(original.bytes) !== original.sha || heightMm !== k52PrintHeightMm(widthMm,original)) {
        throw reject("Высота принта должна соответствовать ширине и пропорциям PNG.");
    }
    const {polygon,center,clearance,halfWidth,panelHeight}=placeOnPanel(dxf,panel,widthMm,heightMm,xFromCenterMm,downFromTopMm);
    // Decode and re-encode. No user XML, metadata, or remote image reference is ever emitted.
    const normalized=await sharp(original.bytes,{limitInputPixels:2048*2048,failOn:"error"}).autoOrient().toColourspace("srgb").png().toBuffer().catch(()=>null);
    if(!normalized || normalized.length>4*1024*1024) throw reject("Не удалось подготовить безопасную копию PNG для QA.");
    const src="data:image/png;base64,"+normalized.toString("base64");
    const bytes=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" viewBox="0 0 ${widthMm} ${heightMm}"><desc>K52 QA / RELEASE=false / DO NOT CUT</desc><image width="${widthMm}" height="${heightMm}" href="${src}"/></svg>`);
    const markup=polygon.map(([x,y])=>`${x.toFixed(5)},${y.toFixed(5)}`).join(" ");
    const pixels={width:original.width,height:original.height};
    const interactivePreview:K52QaPrintPreview={
        panel,
        outline:polygon,
        viewBox:[-halfWidth-8,-8,2*halfWidth+16,panelHeight+16],
        image:src,
        pixels,
    };
    const preview=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-halfWidth-5} -30 ${2*halfWidth+10} ${panelHeight+38}"><title>K52 QA CAD-only preview — DO NOT CUT</title><text x="${-halfWidth}" y="-11" font-size="13">K52 QA / CAD mm / DO NOT CUT</text><polygon points="${markup}" fill="#f3f0e9" stroke="#42413e" stroke-width="1"/><image x="${xFromCenterMm-widthMm/2}" y="${downFromTopMm-heightMm/2}" width="${widthMm}" height="${heightMm}" href="${src}"/></svg>`);
    const metadata:QaPrintMeta={fixtureId:"k52-qa-owned-png-v1",artworkSha256:original.sha,svgSha256:hash(bytes),dxfSha256:hash(dxf),
        panel,widthMm,heightMm,centerMm:center,minClearanceMm:clearance,keepoutQaMm:QA_EDGE_MM,revision,calculationId,
        filename:`K52-QA-OWNED-${panel.replaceAll("_","-").toUpperCase()}-DO-NOT-CUT.svg`,release:false,
        ...(rotationToDxfDeg ? {rotationToDxfDeg} : {}),
        anchor:{datum:`${panel}-seam-top-center`,xRightMm:xFromCenterMm,downMm:downFromTopMm}};
    return {metadata,bytes,preview,pixels,interactivePreview};
}

export function storeQaPrint(db:DatabaseSync,artifact:ReturnType<typeof prepareQaBackPrint>) {
    // Preserve the table used by existing back-print archives.
    db.exec("CREATE TABLE IF NOT EXISTS qa_k52_back_print (revision TEXT PRIMARY KEY, calculation_id TEXT NOT NULL, meta TEXT NOT NULL, bytes BLOB NOT NULL)");
    db.prepare("INSERT INTO qa_k52_back_print(revision,calculation_id,meta,bytes) VALUES(?,?,?,?)")
      .run(artifact.metadata.revision,artifact.metadata.calculationId,JSON.stringify(artifact.metadata),artifact.bytes);
}
export function readQaPrint(db:DatabaseSync,revision:string,calculationId:string,dxfSha256:string,panel:K52QaPrintPanel) {
    if(!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='qa_k52_back_print' AND type='table'").get())return null;
    const row=db.prepare("SELECT meta,bytes FROM qa_k52_back_print WHERE revision=? AND calculation_id=?").get(revision,calculationId);
    if(!row || !(row.bytes instanceof Uint8Array))return null;
    const metadata=JSON.parse(String(row.meta)) as QaPrintMeta;
    if(![qaBackPrintId,"k52-qa-owned-png-v1"].includes(metadata.fixtureId) || metadata.revision!==revision || metadata.calculationId!==calculationId ||
        metadata.panel!==panel || metadata.release!==false || metadata.dxfSha256!==dxfSha256 || metadata.svgSha256!==hash(row.bytes))return null;
    if((metadata.rotationToDxfDeg ?? 0)!==k52QaPrintPanels[panel].rotationToDxfDeg ||
        (panel!=="back" && metadata.anchor?.datum!==`${panel}-seam-top-center`))return null;
    return {metadata,bytes:row.bytes};
}
