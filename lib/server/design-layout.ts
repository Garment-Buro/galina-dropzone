import { readFileSync } from "node:fs";
import { join } from "node:path";
import { imageSize } from "image-size";
import type { PurchaseFit,Size } from "@/lib/contracts";
import { DEFAULT_SIZE_DIMENSIONS } from "@/lib/gb-constructor/constants";
import type { ConstructorDraftState } from "@/lib/gb-constructor/types";
import { DEFAULT_DECORATION_CATALOG } from "@/lib/gb-constructor/config/defaultDecorations";
import { database } from "./db";
import { RequestError } from "./errors";

// One transform feeds browser previews, saved configurations and the physical job.
// Move each centre with the garment while preserving the physical size and angle.
export function layoutForFit(draft:ConstructorDraftState,size:Size,fit?:PurchaseFit) {
  const {modelBounds:from,customization:author}=draft;
  const sourceEdge=Math.min(from.width,from.height);
  const sameSize=author.selectedSize===size;
  const garment={...(sameSize ? author.garment : DEFAULT_SIZE_DIMENSIONS[size])};
  if (fit) garment.widthCm=fit.widthCm;
  if (fit?.garmentLengthCm !== undefined) garment.heightCm=fit.garmentLengthCm;
  const edge=sameSize && garment.widthCm===author.garment.widthCm && garment.heightCm===author.garment.heightCm ? sourceEdge :
    Math.min(garment.heightCm,garment.widthCm,80)*10;
  const factor=edge/sourceEdge;
  const next={x:400-edge/2,y:400-edge/2,width:edge,height:edge};
  const decorations=author.decorations.map(layer=>{
    const x=400+(layer.x-from.x-from.width/2)*factor,y=400+(layer.y-from.y-from.height/2)*factor;
    const widthCm=(layer.originalWidth ?? 50)*layer.scale/10;
    const heightCm=(layer.originalHeight ?? layer.originalWidth ?? 50)*layer.scale/10;
    return {...layer,widthCm,heightCm,x,y};
  });
  return {...draft,modelBounds:next,customization:{...author,selectedSize:size,garment,decorations}};
}

// Read the deployed original once per asset. Preset IDs can share the same WebP.
const printSources = new Map<string,{width:number;height:number}>();
function presetDimensions(src:string) {
  const cached=printSources.get(src);
  if (cached) return cached;
  const {width,height}=imageSize(readFileSync(join(/* turbopackIgnore: true */process.cwd(),"public",src)));
  printSources.set(src,{width,height});
  return {width,height};
}
export function printQuality(draft:ConstructorDraftState) {
  const notes:string[]=[];
  let issue:string|undefined;
  for (const layer of draft.customization.decorations) {
    if (layer.text) continue;
    const preset=DEFAULT_DECORATION_CATALOG.find(p=>p.id===layer.variantId);
    if (preset && preset.categoryId!=="prints") continue;
    const source=preset ? presetDimensions(preset.src) : layer.originalId && database().prepare("SELECT width,height FROM design_originals WHERE id=? AND owner IS NOT NULL").get(layer.originalId);
    if (!source) {issue="Для печати нужен исходник · "+layer.name;continue;}
    const dpi=Math.floor(Math.min(Number(source.width)/layer.widthCm,Number(source.height)/layer.heightCm)*2.54);
    const message=layer.name+" · "+dpi+" ppi";
    if (dpi<100) issue=message+". Для этого размера нужно от 100 ppi. Уменьшите принт или замените файл.";
    else notes.push(message+(dpi<200 ? " · желательно от 200 ppi" : ""));
  }
  return {issue,notes};
}

export function checkLayout(draft:ConstructorDraftState) {
  const {issue}=printQuality(draft);
  if (issue) throw new RequestError(issue);
}
