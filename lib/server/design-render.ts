import { constructorModelImage } from "./constructor-catalog";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { openSync, type Font } from "fontkit";
import sharp from "sharp";
import type { ConstructorDecoration, ConstructorDraftState, ModelView, TextDecoration } from "@/lib/gb-constructor/types";
import { DEFAULT_DECORATION_CATALOG } from "@/lib/gb-constructor/config/defaultDecorations";
import { RequestError } from "./errors";
import { readOriginal } from "./design-originals";
import { photoMaxPixels } from "@/lib/gb-constructor/photos";

import type { FieldBox, FieldStyle, FieldStyles, ProductTextField } from "@/lib/contracts";
import { fieldStyleSchema } from "@/lib/lettering-schema";

// Existing orders and designs store plain strings. Only a changed style needs
// the extended value. Keep the rest of the checkout contract string-based.
export type Fields = Record<string, string | (FieldStyle & { content: string })>;

export function unpackFields(stored: Fields) {
  const fields: Record<string, string> = Object.create(null);
  const fieldStyles: FieldStyles = Object.create(null);
  for (const [id, value] of Object.entries(stored)) {
    if (typeof value === "string") {
      fields[id] = value;
    } else {
      fields[id] = value.content;
      fieldStyles[id] = { fontId: value.fontId, color: value.color };
    }
  }
  return { fields, ...(Object.keys(fieldStyles).length ? { fieldStyles } : {}) };
}

export function textForLayer(layer: ConstructorDecoration, fields: Fields) {
  if (!layer.text?.editable || !Object.hasOwn(fields, layer.uid)) return layer.text;
  const value = fields[layer.uid];
  return { ...layer.text, ...(typeof value === "string" ? { content: value } : value) };
}

const fonts = new Map<string,Font>();
const presets = new Map(DEFAULT_DECORATION_CATALOG.map(p=>[p.id,p]));
const asset = (path:string) => join(/* turbopackIgnore: true */process.cwd(),"public",path);

// Lettering is outlined from the same pinned font files as the editor. No user string enters SVG markup.
export function outline(text:TextDecoration, content:string) {
  let font = fonts.get(text.fontId);
  if (!font) {
    font = openSync(asset(`gb-constructor/fonts/${text.fontId}.ttf`)) as Font;
    fonts.set(text.fontId,font);
  }
  if (!content.trim() || /[\p{Cf}\p{Cc}]/u.test(content.replaceAll("\n","")) || content.split("\n").length > 6)
    throw new RequestError("Проверьте текст надписи и количество строк.");
  const lines = content.split("\n").map(line=>font.layout(line));
  const pad = Math.ceil(text.fontSize/4);
  const unit = text.fontSize/font.unitsPerEm;
  const height = Math.ceil(text.fontSize*1.3*lines.length)+2*pad;
  const width = Math.ceil(Math.max(...lines.map(line=>line.advanceWidth*unit)))+2*pad;
  const paths = lines.map((line,i)=>{
    const y = pad+text.fontSize*(1+1.3*i);
    let x = (width-line.advanceWidth*unit)/2;
    return line.glyphs.map((glyph,index)=>{
      if (!glyph.id) throw new RequestError("Для этого символа в шрифте нет знака. Замените его или выберите другой шрифт.");
      const pos = line.positions[index];
      const transform = `translate(${x+unit*pos.xOffset} ${y-unit*pos.yOffset}) scale(${unit} ${-unit})`;
      x += unit*pos.xAdvance;
      return `<path transform="${transform}" d="${glyph.path.toSVG()}"/>`;
    }).join("");
  }).join("");
  return {width,height,paths:`<g fill="${text.color}">${paths}</g>`};
}

// A square flat photo is centred on the short side of the garment bounds.
function fieldBox(bounds: ConstructorDraftState["modelBounds"], layer: ConstructorDecoration): FieldBox {
  const scale = 100 / Math.min(bounds.width, bounds.height);
  return {
    x: 50 + (layer.x - bounds.x - bounds.width / 2) * scale,
    y: 50 + (layer.y - bounds.y - bounds.height / 2) * scale,
    width: (layer.originalWidth ?? 50) * layer.scale * scale,
    height: (layer.originalHeight ?? layer.originalWidth ?? 50) * layer.scale * scale,
    rotation: layer.rotation,
  };
}

export function textFields(draft: ConstructorDraftState): ProductTextField[] {
  return draft.customization.decorations.flatMap(layer => layer.text?.editable ? [{
    id: layer.uid, example: layer.text.content, maxLength: layer.text.maxLength!, side: layer.view,
    fontId: layer.text.fontId, color: layer.text.color, box: fieldBox(draft.modelBounds, layer),
  }] : []);
}

export function validateFields(draft: ConstructorDraftState, values: Record<string, string> = {},
    allowExample = false, styles: FieldStyles = {}) {
  const fields:Fields = Object.create(null);
  for (const layer of draft.customization.decorations) {
    if (!layer.text?.editable) continue;
    const value = (Object.hasOwn(values,layer.uid) && values[layer.uid].trim()) || (allowExample ? layer.text.content : "");
    if (!value || value.length > layer.text.maxLength! || /[\n\r]/.test(value)) {
      throw new RequestError(`Введите надпись в одну строку до ${layer.text.maxLength} символов.`);
    }
    const ink = Object.hasOwn(styles, layer.uid) ? fieldStyleSchema.parse(styles[layer.uid]) : undefined;
    const drawing = outline(ink ? { ...layer.text, ...ink } : layer.text, value);
    // Shrink longer phrases inside the fixed box. Extremely small lettering is illegible in print.
    const heightMm = Math.min(layer.widthCm/drawing.width,layer.heightCm/drawing.height)*layer.text.fontSize*10;
    if (heightMm < 3) throw new RequestError("Буквы меньше 3 мм. Сократите надпись или увеличьте поле.");
    fields[layer.uid] = ink && (ink.fontId !== layer.text.fontId || ink.color !== layer.text.color)
      ? { content: value, fontId: ink.fontId, color: ink.color } : value;
  }
  if ([...Object.keys(values), ...Object.keys(styles)].some(key => !Object.hasOwn(fields, key))) {
    throw new RequestError("Это поле закрыто автором.");
  }
  return fields;
}

export async function layerBytes(layer:ConstructorDecoration) {
  const preset = presets.get(layer.variantId);
  if (preset) return readFile(asset(preset.src));
  if (layer.originalId) return Buffer.from((await readOriginal(layer.originalId)).bytes);
  if (!layer.image.startsWith("data:image/")) throw new RequestError("Отсутствует исходник слоя.");
  return Buffer.from(layer.image.slice(layer.image.indexOf(",")+1),"base64");
}

// Use an embedded, orientation-corrected raster or vector curves, never a remote URL.
export async function layerDrawing(layer:ConstructorDecoration, fields:Fields, preview:boolean, authorizedBytes?:Uint8Array) {
  const text = textForLayer(layer, fields);
  if (text) {
    const drawing = outline(text, text.content);
    return {width:drawing.width,height:drawing.height,svg:drawing.paths};
  }
  const bytes = authorizedBytes ?? await layerBytes(layer);
  const img = sharp(bytes,{limitInputPixels:photoMaxPixels}).autoOrient();
  if (preview) img.resize(900,900,{fit:"inside",withoutEnlargement:true});
  const {data,info:{width,height}} = await img.png().toBuffer({resolveWithObject:true});
  return {width,height,svg:`<image width="${width}" height="${height}" href="data:image/png;base64,${data.toString("base64")}"/>`};
}

export function placedDrawing(drawing:{width:number;height:number;svg:string},x:number,y:number,w:number,h:number,angle:number) {
  const scale = Math.min(w/drawing.width,h/drawing.height);
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale}) translate(${-drawing.width/2} ${-drawing.height/2})">${drawing.svg}</g>`;
}

// Measured centre line, vertical reference and scale, in the 768 × 1024 studio crops.
const studios:Record<number,{name:string;front:number[];back:number[]}> = {
  6:{name:"oversize",front:[386,362,765],back:[377,353,795]},
  7:{name:"straight",front:[384,365,675],back:[382,354,715]},
  8:{name:"slim",front:[391,373,555],back:[389,361,575]},
};

export async function renderSide(draft:ConstructorDraftState,productId:number,side:ModelView,fields:Fields={},look=false, originals?:ReadonlyMap<string,Uint8Array>) {
  const modelImage = draft.customization.modelImages[side];
  const libraryId = /^\/api\/constructor\/model\/(\d+)$/.exec(modelImage)?.[1];
  // The three studio photos show black hoodies. Keep the actual SKU photograph
  // for all other colours, including fitting previews.
  const studio = look && !libraryId && studios[productId];
  const width = studio ? 768 : 1024, height = 1024;
  const [center,top,scale] = studio ? studio[side] : [512,side==="front"?358.4:327.68,1024];
  const path = studio ? `gb-constructor/fitting/${studio.name}.png` : modelImage;
  const base = sharp(libraryId ? constructorModelImage(libraryId).bytes : asset(path)).autoOrient();
  if (studio) base.extract({left:side==="front"?0:768,top:0,width,height});
  else base.resize(width,height,{fit:"contain",background:"white"});
  const pixels = await base.flatten({background:"white"}).toColourspace("srgb").removeAlpha().raw().toBuffer();
  const bounds = draft.modelBounds;
  const edge = Math.min(bounds.width,bounds.height);
  const x0 = bounds.x+bounds.width/2;
  const y0 = bounds.y+bounds.height/2+edge*(side==="front"?-.15:-.18);
  const artwork:string[] = [];
  const sources = new Map<string,Awaited<ReturnType<typeof layerDrawing>>>();
  for (const layer of draft.customization.decorations) {
    if (layer.view!==side) continue;
    const key = layer.text ? "type:"+layer.uid : layer.originalId ?? (presets.has(layer.variantId) ? layer.variantId : "upload:"+layer.uid);
    const drawing = sources.get(key) ?? await layerDrawing(layer,fields,true, layer.originalId ? originals?.get(layer.originalId) : undefined);
    sources.set(key,drawing);
    const w = (layer.originalWidth ?? 50)*layer.scale*scale/edge;
    const h = (layer.originalHeight ?? layer.originalWidth ?? 50)*layer.scale*scale/edge;
    artwork.push(placedDrawing(drawing,center+(layer.x-x0)*scale/edge,top+(layer.y-y0)*scale/edge,w,h,layer.rotation));
  }
  const raw = {width,height,channels:3 as const};
  if (artwork.length) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${artwork.join("")}</svg>`;
    const ink = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
    const folds = await sharp(pixels,{raw}).greyscale().blur(5).raw().toBuffer();
    // Warp along local fabric gradients. Mask the background and transfer light and fine fibre texture.
    for (let y=6;y<height-6;y++) for (let x=6;x<width-6;x++) {
      const i = y*width+x;
      if (studios[productId] && folds[i]>(libraryId ? 245 : 100)) continue;
      const dx = Math.round(Math.max(-4,Math.min(4,(folds[i+5]-folds[i-5])*.22)));
      const dy = Math.round(Math.max(-4,Math.min(4,(folds[i+width*5]-folds[i-width*5])*.23)));
      const pos = 4*(i+dx+width*dy);
      const opacity = ink[pos+3]/255*.95;
      if (opacity===0) continue;
      const light = Math.max(.45,Math.min(1.11,.70+.011*folds[i]+.009*(pixels[3*i+1]-folds[i])));
      for (let c=0;c<3;c++) pixels[3*i+c]=Math.min(255,Math.round(pixels[3*i+c]*(1-opacity)+ink[pos+c]*light*opacity));
    }
  }
  return sharp(pixels,{raw}).webp({quality:92}).toBuffer();
}
