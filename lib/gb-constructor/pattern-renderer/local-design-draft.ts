import type {Artwork,K52FabricPreview} from "./layout";
import type {PrintSource} from "./print-preflight";
import type {Zipper} from "./finishing";
import type {K52Dimensions} from "../k52-dimensions";
import type {GarmentFit} from "../types";

export type LocalDesignFile={id:string;name:string;image:string;canvas:HTMLCanvasElement;printSource:PrintSource};
export type LocalDesignFrame={zip:Zipper;part:number;layers:Artwork[];selected:string|null};
export type LocalDesignDraft={frame:LocalDesignFrame;files:LocalDesignFile[];fabric:K52FabricPreview;dimensions:K52Dimensions;fit:GarmentFit;comment:string};
type StoredSource=Omit<PrintSource,"original"|"mask"|"texturePreviewMask">&{original:Blob;mask?:Blob;texturePreviewMask?:Blob};
type StoredArt=Omit<Artwork,"image"|"printSource">&{image:Blob;printSource?:StoredSource};
type StoredFile=Omit<LocalDesignFile,"canvas"|"printSource">&{canvas:Blob;printSource:StoredSource};
type StoredDraft=Omit<LocalDesignDraft,"frame"|"files">&{version:1;savedAt:number;frame:Omit<LocalDesignFrame,"layers">&{layers:StoredArt[]};files:StoredFile[]};

const DB="collaba-k52-local-draft-v1",STORE="designs";
function openDb():Promise<IDBDatabase>{
    return new Promise((resolve,reject)=>{
        if(typeof indexedDB==="undefined"){reject(new Error("Локальное хранилище недоступно"));return;}
        const request=indexedDB.open(DB,1);
        request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE)};
        request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
}
async function dbOperation<T>(mode:IDBTransactionMode,run:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
    const db=await openDb();
    try{return await new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE,mode),req=run(tx.objectStore(STORE));
        tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error??req.error);tx.onabort=()=>reject(tx.error??new Error("Сохранение прервано"));
    });}finally{db.close();}
}
function blob(canvas:HTMLCanvasElement):Promise<Blob>{
    return new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("Не удалось сохранить изображение")),"image/png"));
}
async function canvasFrom(blob:Blob){
    const url=URL.createObjectURL(blob);
    try{
        const image=new Image();image.src=url;await image.decode();
        const canvas=document.createElement("canvas");canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
        canvas.getContext("2d")!.drawImage(image,0,0);return canvas;
    }finally{URL.revokeObjectURL(url);}
}
async function storeSource(source:PrintSource):Promise<StoredSource>{
    const {original,mask,texturePreviewMask,...rest}=source;
    return {...rest,original:await blob(original),mask:mask?await blob(mask):undefined,texturePreviewMask:texturePreviewMask?await blob(texturePreviewMask):undefined};
}
async function loadSource(source:StoredSource):Promise<PrintSource>{
    const {original,mask,texturePreviewMask,...rest}=source;
    return {...rest,original:await canvasFrom(original),mask:mask?await canvasFrom(mask):undefined,texturePreviewMask:texturePreviewMask?await canvasFrom(texturePreviewMask):undefined};
}
export async function saveLocalDesignDraft(key:string,draft:LocalDesignDraft){
    const {frame,files,...rest}=draft;
    const layers:StoredArt[]=await Promise.all(frame.layers.map(async ({image,printSource,...art})=>({...art,image:await blob(image),printSource:printSource?await storeSource(printSource):undefined})));
    const storedFiles:StoredFile[]=await Promise.all(files.map(async ({canvas,printSource,...file})=>({...file,canvas:await blob(canvas),printSource:await storeSource(printSource)})));
    const value:StoredDraft={...rest,version:1,savedAt:Date.now(),frame:{...frame,layers},files:storedFiles};
    await dbOperation("readwrite",store=>store.put(value,key));
}
export async function hasLocalDesignDraft(key:string){
    return (await dbOperation("readonly",store=>store.count(key)))>0;
}
export async function readLocalDesignDraft(key:string):Promise<LocalDesignDraft|null>{
    const value=await dbOperation("readonly",store=>store.get(key)) as StoredDraft|undefined;
    if(!value||value.version!==1)return null;
    const {frame,files,version:_,savedAt:__,...rest}=value;
    const layers:Artwork[]=await Promise.all(frame.layers.map(async ({image,printSource,...art})=>({...art,image:await canvasFrom(image),printSource:printSource?await loadSource(printSource):undefined})));
    const loadedFiles:LocalDesignFile[]=await Promise.all(files.map(async ({canvas,printSource,...file})=>({...file,canvas:await canvasFrom(canvas),printSource:await loadSource(printSource)})));
    return {...rest,frame:{...frame,layers},files:loadedFiles};
}
