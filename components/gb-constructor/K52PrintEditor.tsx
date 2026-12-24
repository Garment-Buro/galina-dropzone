"use client";
import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from "react";
import {ArrowLeft,ChevronDown,Crop,Eraser,Redo2,Undo2,WandSparkles,Brush,Scan} from "lucide-react";
import {applyMask,blankMask,connectedColorCut,copyCanvas,hasUniformPrintBorder,printQuality,segmentPrintMask,type PrintSource,type PrintQuality} from "@/lib/gb-constructor/pattern-renderer/print-preflight";
import {nativeGlide,motionSample,releaseVelocity,updateMotion,type MotionSample} from "@/lib/gb-constructor/pattern-renderer/gesture-motion";
import {colorRangeMap} from "@/lib/gb-constructor/pattern-renderer/color-range";
import {printTextures,textureCanvas,texturePixels,textureMask,type PrintTexture} from "@/lib/gb-constructor/pattern-renderer/print-textures";
import styles from "./K52PrintEditor.module.css";

type Tool="erase"|"restore"|"crop"|"background"|"texture";
type Point={x:number;y:number};
type CropRect={left:number;top:number;right:number;bottom:number};
type CropHandle="nw"|"n"|"ne"|"e"|"se"|"s"|"sw"|"w"|"move";
type CropSession={base:HTMLCanvasElement;rect:CropRect};
type View={scale:number;x:number;y:number};
type Action={before:HTMLCanvasElement;after:HTMLCanvasElement;kind:Tool;beforeTexture:PrintTexture;afterTexture:PrintTexture;beforeScale:number;afterScale:number;cropBefore?:CropRect;cropAfter?:CropRect;cropBase?:HTMLCanvasElement};
const startView:View={scale:1,x:0,y:0};
const defaultRange=16;
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const midpoint=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});

export function K52PrintEditor({source,name,widthMm,heightMm,onClose,onApply,onShrink,onPreview,initialImage,initialQuality}:{
    source:PrintSource;name:string;widthMm:number;heightMm:number;initialImage?:HTMLCanvasElement;initialQuality?:PrintQuality;
    onShrink?:()=>void;onPreview:(image:HTMLCanvasElement)=>void;onClose:()=>void;onApply:(source:PrintSource,image:HTMLCanvasElement)=>void;
}){
    const mask=useRef<HTMLCanvasElement|null>(null);
    if(!mask.current)mask.current=source.mask?copyCanvas(source.mask):blankMask(source.original);
    const canvas=useRef<HTMLCanvasElement>(null),stage=useRef<HTMLDivElement>(null),body=useRef<HTMLDivElement>(null),tools=useRef<HTMLDivElement>(null),context=useRef<HTMLDivElement>(null);
    const backButton=useRef<HTMLButtonElement>(null);
    const history=useRef<{past:Action[];future:Action[]}>({past:[],future:[]});
    const color=useRef<{action:Action;map:Uint8Array;base:ImageData;dirty:boolean}|null>(null);
    const colorRaf=useRef(0),rangeRef=useRef(defaultRange),worker=useRef<Worker|null>(null),requestId=useRef(0),colorTimer=useRef(0),rangeDragging=useRef(false);
    const texture=useRef<PrintTexture>(source.texture??"none");
    const textureAmount=useRef(source.textureScale??100);
    const textureCache=useRef(new Map<string,HTMLCanvasElement>(source.texturePreviewMask&&source.texture?[[(source.texture+":"+textureAmount.current),source.texturePreviewMask]]:[]));
    const textureWorker=useRef<Worker|null>(null),textureJob=useRef(0),textureTimer=useRef(0);
    const textureRequest=useRef({id:texture.current,amount:textureAmount.current});
    const textureAction=useRef<Action|null>(null);
    const textureSizeControl=useRef<HTMLLabelElement>(null);
    const textureRevealRequest=useRef<PrintTexture|null>(null);
    const [textureRevealVersion,setTextureRevealVersion]=useState(0);
    const cropSession=useRef<CropSession|null>(null);
    const cropDrag=useRef<{id:number;handle:CropHandle;start:Point;rect:CropRect;minW:number;minH:number}|null>(null);
    const [cropRect,setCropRect]=useState<CropRect|null>(null);
    const [cropBox,setCropBox]=useState<{left:number;top:number;width:number;height:number}|null>(null);
    const pending=useRef<AbortController|null>(null);
    const alive=useRef(true);
    const pointers=useRef(new Map<number,Point>());
    const single=useRef<{id:number;start:Point;last:Point;initial:Point;before:HTMLCanvasElement|null;eligible:boolean;scrollStart:number;scrolling:boolean;motion:MotionSample}|null>(null);
    const scrollCoast=useRef<(()=>void)|null>(null);
    const stopScroll=()=>{const stop=scrollCoast.current;scrollCoast.current=null;stop?.();};
    const pinch=useRef<{distance:number;mid:Point;view:View}|null>(null);
    const pinched=useRef(false);
    const viewRef=useRef<View>(startView);
    const brushRef=useRef(24);
    const resized=useRef(false),edited=useRef(false);
    const [mode,setMode]=useState<Tool|null>(null);
    const [backgroundMode,setBackgroundMode]=useState<"auto"|"color">("auto");
    const [sample,setSample]=useState(false);
    const [range,setRange]=useState(defaultRange);
    const [sampleColor,setSampleColor]=useState<string|null>(null);
    const [colorComputing,setColorComputing]=useState(false);
    const [preset,setPreset]=useState<PrintTexture>(texture.current);
    const [textureSize,setTextureSize]=useState(textureAmount.current);
    const [textureBusy,setTextureBusy]=useState(false);
    const [textureTiles]=useState(()=>printTextures.map(t=>({...t,image:textureMask(120,80,t.id).toDataURL()})));
    const [qualityDetails,setQualityDetails]=useState(false);
    const [radius,setRadius]=useState(24);
    const [notice,setNotice]=useState("");
    const [version,setVersion]=useState(0);
    const [busy,setBusy]=useState(false);
    const [view,setView]=useState<View>(startView);
    const [quality,setQuality]=useState(()=>initialQuality??printQuality(initialImage??composite(mask.current!),source.pixels,widthMm,heightMm));

    function composite(base:HTMLCanvasElement){
        const print=applyMask(source.original,base),id=texture.current;
        if(id==="none")return print;
        const key=id+":"+textureAmount.current;
        let overlay=textureCache.current.get(key);
        if(!overlay){overlay=textureMask(print.width,print.height,id,textureAmount.current);cacheTexture(key,overlay);}

        const ctx=print.getContext("2d")!;ctx.globalCompositeOperation="destination-in";ctx.drawImage(overlay,0,0);
        return print;
    }
    function render(emit=true,check=true){
        const result=composite(mask.current!);
        if(check)setQuality(printQuality(result,source.pixels,widthMm,heightMm));
        const target=canvas.current;
        if(target){
            const ctx=target.getContext("2d")!;
            ctx.clearRect(0,0,target.width,target.height);
            ctx.drawImage(cropSession.current?composite(cropSession.current.base):result,0,0);
        }
        if(emit)onPreview(result);
        return result;
    }
    useLayoutEffect(()=>{const target=canvas.current;
        if(target)target.getContext("2d")!.drawImage(initialImage??composite(mask.current!),0,0);
    },[]);
    useEffect(()=>{setQuality(printQuality(composite(mask.current!),source.pixels,widthMm,heightMm));},[widthMm,heightMm]);
    useEffect(()=>{
        alive.current=true;
        const timer=window.setTimeout(()=>backButton.current?.focus({preventScroll:true}),230);
        return()=>{alive.current=false;stopScroll();window.clearTimeout(timer);pending.current?.abort();worker.current?.terminate();textureWorker.current?.terminate();window.clearTimeout(textureTimer.current);window.clearTimeout(colorTimer.current);cancelAnimationFrame(colorRaf.current);};
    },[]);
    useEffect(()=>{const handler=(ev:KeyboardEvent)=>{if(ev.key==="Escape"){ev.stopPropagation();close();}};document.addEventListener("keydown",handler);return()=>document.removeEventListener("keydown",handler);},[onClose]);
    useLayoutEffect(()=>{
        if(!mode)return;
        const frame=requestAnimationFrame(()=>{
            const scroll=body.current,bar=tools.current,panel=context.current;if(!scroll||!bar||!panel)return;
            const r=scroll.getBoundingClientRect(),end=panel.getBoundingClientRect().bottom;
            // Before selecting a color, leave the image visible and let the user
            // scroll to the settings; after a selection bring the controls into view.
            if(mode==="background"&&backgroundMode==="color"&&!sample){
                scroll.scrollTo({top:0,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});return;
            }
            if(end>r.bottom-4)scroll.scrollTo({top:Math.max(0,scroll.scrollTop+bar.getBoundingClientRect().top-r.top-6),behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
        });
        return()=>cancelAnimationFrame(frame);
    },[mode,backgroundMode,sample]);
    useLayoutEffect(()=>{
        if(mode!=="texture"||!textureRevealVersion)return;
        const frame=requestAnimationFrame(()=>{
            const scroll=body.current,control=textureSizeControl.current;
            if(!scroll||!control||!alive.current)return;
            const r=scroll.getBoundingClientRect(),c=control.getBoundingClientRect();
            const top=c.top<r.top+8?scroll.scrollTop+c.top-r.top-8:scroll.scrollTop+Math.max(0,c.bottom-r.bottom+12);
            if(Math.abs(top-scroll.scrollTop)>2){
                stopScroll();
                scroll.scrollTo({top:Math.max(0,top),behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
            }
        });
        return()=>cancelAnimationFrame(frame);
    },[textureRevealVersion,mode]);
    function fullCrop():CropRect{return {left:0,top:0,right:source.original.width,bottom:source.original.height};}
    function updateCrop(rect:CropRect){if(cropSession.current)cropSession.current.rect=rect;setCropRect(rect);}
    function beginCrop(){const rect=fullCrop();cropSession.current={base:copyCanvas(mask.current!),rect};cropDrag.current=null;setCropRect(rect);render(false,false);}
    function leaveCrop(){cropDrag.current=null;cropSession.current=null;setCropRect(null);setCropBox(null);render(false,false);}
    useLayoutEffect(()=>{
        if(mode!=="crop"||!cropRect)return;
        const c=canvas.current,box=stage.current;if(!c||!box)return;
        const measure=()=>{const r=c.getBoundingClientRect(),b=box.getBoundingClientRect(),sx=r.width/source.original.width,sy=r.height/source.original.height;
            setCropBox({left:r.left-b.left+cropRect.left*sx,top:r.top-b.top+cropRect.top*sy,width:(cropRect.right-cropRect.left)*sx,height:(cropRect.bottom-cropRect.top)*sy});};
        measure();const observer=new ResizeObserver(measure);observer.observe(c);observer.observe(box);return()=>observer.disconnect();
    },[mode,cropRect,view,source.original.width,source.original.height]);
    function rawCropPoint(p:Point){const r=canvas.current!.getBoundingClientRect();return {x:(p.x-r.left)*source.original.width/r.width,y:(p.y-r.top)*source.original.height/r.height};}
    function cropHandleAt(p:Point):CropHandle|null{
        const rect=cropSession.current?.rect,c=canvas.current;if(!rect||!c)return null;
        const r=c.getBoundingClientRect(),sx=r.width/source.original.width,sy=r.height/source.original.height;
        const l=r.left+rect.left*sx,t=r.top+rect.top*sy,rr=r.left+rect.right*sx,b=r.top+rect.bottom*sy,q=24;
        if(p.x<l-q||p.x>rr+q||p.y<t-q||p.y>b+q)return null;
        const west=Math.abs(p.x-l)<=q,east=Math.abs(p.x-rr)<=q,north=Math.abs(p.y-t)<=q,south=Math.abs(p.y-b)<=q;
        const x=west&&east?(Math.abs(p.x-l)<Math.abs(p.x-rr)?"w":"e"):west?"w":east?"e":"";
        const y=north&&south?(Math.abs(p.y-t)<Math.abs(p.y-b)?"n":"s"):north?"n":south?"s":"";
        if(x||y)return (y+x) as CropHandle;
        return p.x>=l&&p.x<=rr&&p.y>=t&&p.y<=b?"move":null;
    }
    function dragCrop(p:Point){
        const drag=cropDrag.current;if(!drag)return;
        const point=rawCropPoint(p),dx=point.x-drag.start.x,dy=point.y-drag.start.y;
        const rect=drag.rect,w=source.original.width,h=source.original.height;
        let {left,right,top,bottom}=rect;
        if(drag.handle==="move"){const x=clamp(dx,-left,w-right),y=clamp(dy,-top,h-bottom);left+=x;right+=x;top+=y;bottom+=y;}
        else{
            if(drag.handle.includes("w"))left=clamp(left+dx,0,right-drag.minW);
            if(drag.handle.includes("e"))right=clamp(right+dx,left+drag.minW,w);
            if(drag.handle.includes("n"))top=clamp(top+dy,0,bottom-drag.minH);
            if(drag.handle.includes("s"))bottom=clamp(bottom+dy,top+drag.minH,h);
        }
        updateCrop({left,top,right,bottom});
    }
    function commitCrop(beforeRect:CropRect){
        const session=cropSession.current;if(!session)return;const rect=session.rect;
        if(Object.keys(rect).every(key=>Math.abs(rect[key as keyof CropRect]-beforeRect[key as keyof CropRect])<1))return;
        const before=copyCanvas(mask.current!),m=copyCanvas(session.base),ctx=m.getContext("2d")!,{left,right,top,bottom}=rect;
        ctx.clearRect(0,0,m.width,top);ctx.clearRect(0,bottom,m.width,m.height-bottom);
        ctx.clearRect(0,top,left,bottom-top);ctx.clearRect(right,top,m.width-right,bottom-top);
        mask.current=m;const action=record(before,m,"crop");action.cropBefore=beforeRect;action.cropAfter={...rect};action.cropBase=session.base;render();
    }
    function restoreCropHistory(action:Action,after:boolean){
        if(mode!=="crop")return;const rect=after?action.cropAfter:action.cropBefore;
        if(rect&&action.cropBase){cropSession.current={base:action.cropBase,rect:{...rect}};setCropRect({...rect});}
        else {const reset=fullCrop();cropSession.current={base:copyCanvas(mask.current!),rect:reset};setCropRect(reset);}
    }
    function updateView(next:View){
        const box=stage.current,c=canvas.current;
        if(box&&c){const maxX=Math.max(0,(c.offsetWidth*next.scale-box.clientWidth)/2),maxY=Math.max(0,(c.offsetHeight*next.scale-box.clientHeight)/2);
            next={...next,x:clamp(next.x,-maxX,maxX),y:clamp(next.y,-maxY,maxY)};}
        viewRef.current=next;setView(next);
    }
    useEffect(()=>{
        const el=stage.current;if(!el)return;
        const wheel=(event:WheelEvent)=>{if(!event.ctrlKey&&!event.altKey)return;event.preventDefault();const r=el.getBoundingClientRect(),v=viewRef.current;
            const x=event.clientX-(r.left+r.width/2),y=event.clientY-(r.top+r.height/2),scale=clamp(v.scale*Math.exp(-event.deltaY*.004),1,6),ratio=scale/v.scale;
            updateView({scale,x:x-(x-v.x)*ratio,y:y-(y-v.y)*ratio});};
        el.addEventListener("wheel",wheel,{passive:false});return()=>el.removeEventListener("wheel",wheel);
    },[]);
    function record(before:HTMLCanvasElement,after:HTMLCanvasElement,kind:Action["kind"],beforeTexture=texture.current,afterTexture=texture.current,beforeScale=textureAmount.current,afterScale=textureAmount.current){
        const action:Action={before,after,kind,beforeTexture,afterTexture,beforeScale,afterScale};edited.current=true;history.current.past=[...history.current.past.slice(-14),action];history.current.future=[];
        setVersion(v=>v+1);return action;
    }
    function flushColor(){
        window.clearTimeout(colorTimer.current);
        cancelAnimationFrame(colorRaf.current);colorRaf.current=0;
        if(color.current?.dirty)recalculateColor(true);
    }
    function cancelColorJob(){
        requestId.current++;worker.current?.terminate();worker.current=null;setColorComputing(false);
    }
    function endColor(){flushColor();cancelColorJob();color.current=null;setSample(false);setSampleColor(null);rangeDragging.current=false;}
    function recalculateColor(final=false){
        const selected=color.current;if(!selected)return;
        const {base,map,action}=selected,w=base.width,h=base.height;
        const pixels=new ImageData(new Uint8ClampedArray(base.data),w,h);
        for(let i=0;i<map.length;i++)if(map[i]<=rangeRef.current)pixels.data[i*4+3]=0;
        const result=document.createElement("canvas");result.width=w;result.height=h;
        result.getContext("2d")!.putImageData(pixels,0,0);
        mask.current=result;action.after=result;
        if(final){selected.dirty=false;render();setVersion(v=>v+1);}
        else render(false,false);
    }
    function tune(value:number){
        rangeRef.current=value;setRange(value);
        if(!color.current)return;
        color.current.dirty=true;
        if(!colorRaf.current)colorRaf.current=requestAnimationFrame(()=>{colorRaf.current=0;recalculateColor();});
        window.clearTimeout(colorTimer.current);
        if(!rangeDragging.current)colorTimer.current=window.setTimeout(flushColor,120);
    }
    function releaseRange(){rangeDragging.current=false;window.clearTimeout(colorTimer.current);colorTimer.current=window.setTimeout(flushColor,30);}
    function chooseColor(seed:Point){
        endColor();textureAction.current=null;
        const original=source.original,w=original.width,h=original.height;
        const pixels=original.getContext("2d")!.getImageData(0,0,w,h).data;
        const index=Math.max(0,Math.min(w-1,Math.floor(seed.x)))+Math.max(0,Math.min(h-1,Math.floor(seed.y)))*w;
        const before=copyCanvas(mask.current!),base=before.getContext("2d")!.getImageData(0,0,w,h),id=++requestId.current;
        setSample(true);setSampleColor("rgb("+pixels[index*4]+","+pixels[index*4+1]+","+pixels[index*4+2]+")");setColorComputing(true);setNotice("");
        const ready=(map:Uint8Array)=>{
            if(id!==requestId.current||!alive.current)return;
            worker.current?.terminate();worker.current=null;setColorComputing(false);
            const action=record(before,before,"background");
            color.current={action,map,base,dirty:true};recalculateColor(true);
        };
        try{
            const job=new Worker(new URL("../../lib/gb-constructor/pattern-renderer/color-range.worker.ts",import.meta.url));
            worker.current=job;
            job.onmessage=(event:MessageEvent<ArrayBuffer>)=>ready(new Uint8Array(event.data));
            job.onerror=()=>{if(id===requestId.current){job.terminate();worker.current=null;ready(colorRangeMap(pixels,w,h,index));}};
            const data=pixels.slice().buffer;
            job.postMessage({pixels:data,width:w,height:h,seed:index},[data]);
        }catch{window.setTimeout(()=>{if(id===requestId.current&&alive.current)ready(colorRangeMap(pixels,w,h,index));},0);}
    }
    function cacheTexture(key:string,value:HTMLCanvasElement){
        const cache=textureCache.current;
        if(!cache.has(key)&&cache.size>=10){
            const keep=texture.current+":"+textureAmount.current;
            const candidate=Array.from(cache.keys()).find(k=>k!==keep);if(candidate)cache.delete(candidate);
        }
        cache.set(key,value);
    }
    function cancelTextureJob(){
        textureRevealRequest.current=null;
        textureJob.current++;textureWorker.current?.terminate();textureWorker.current=null;
        window.clearTimeout(textureTimer.current);setTextureBusy(false);
        textureRequest.current={id:texture.current,amount:textureAmount.current};
        setPreset(texture.current);setTextureSize(textureAmount.current);
    }
    function applyTexture(next:PrintTexture,amount:number){
        const previous=texture.current,previousAmount=textureAmount.current;
        texture.current=next;textureAmount.current=amount;setPreset(next);setTextureSize(amount);
        // Only a completed preset choice reveals the slider; changing its
        // scale or undoing an edit must never hijack the user's scroll.
        if(textureRevealRequest.current===next&&next!=="none"){
            textureRevealRequest.current=null;setTextureRevealVersion(v=>v+1);
        }
        if(previous===next&&previousAmount===amount)return;
        if(textureAction.current){
            textureAction.current.afterTexture=next;textureAction.current.afterScale=amount;
            history.current.future=[];
        }else textureAction.current=record(mask.current!,mask.current!,"texture",previous,next,previousAmount,amount);
        render();setVersion(v=>v+1);
    }
    function requestTexture(next:PrintTexture,amount:number,delay=0){
        endColor();textureJob.current++;textureWorker.current?.terminate();textureWorker.current=null;
        window.clearTimeout(textureTimer.current);
        textureRequest.current={id:next,amount};setPreset(next);setTextureSize(amount);
        const key=next+":"+amount;
        if(next==="none"||textureCache.current.has(key)){
            setTextureBusy(false);applyTexture(next,amount);return;
        }
        const token=textureJob.current,w=source.original.width,h=source.original.height;
        setTextureBusy(true);
        const ready=(pixels:Uint8ClampedArray)=>{
            if(token!==textureJob.current||!alive.current)return;
            textureWorker.current?.terminate();textureWorker.current=null;
            cacheTexture(key,textureCanvas(w,h,pixels));setTextureBusy(false);applyTexture(next,amount);
        };
        const fallback=()=>window.setTimeout(()=>{if(token===textureJob.current&&alive.current)ready(texturePixels(w,h,next,amount));},0);
        const run=()=>{
            if(token!==textureJob.current||!alive.current)return;
            try{
                const job=new Worker(new URL("../../lib/gb-constructor/pattern-renderer/print-texture.worker.ts",import.meta.url));
                textureWorker.current=job;
                job.onmessage=(event:MessageEvent<ArrayBuffer>)=>ready(new Uint8ClampedArray(event.data));
                job.onerror=()=>{job.terminate();fallback();};
                job.postMessage({width:w,height:h,preset:next,amount});
            }catch{fallback();}
        };
        textureTimer.current=window.setTimeout(run,delay);
    }
    function chooseTexture(next:PrintTexture){textureRevealRequest.current=next==="none"?null:next;requestTexture(next,textureRequest.current.amount);}
    function resizeTexture(amount:number){requestTexture(textureRequest.current.id,amount,100);}
    function restoreActionTexture(value:PrintTexture,amount:number){
        texture.current=value;textureAmount.current=amount;textureRequest.current={id:value,amount};
        setPreset(value);setTextureSize(amount);textureAction.current=null;
    }
    function undo(){
        endColor();cancelTextureJob();const action=history.current.past.pop();if(!action)return;
        history.current.future.push(action);mask.current=copyCanvas(action.before);restoreActionTexture(action.beforeTexture,action.beforeScale);restoreCropHistory(action,false);render();setVersion(v=>v+1);setNotice("");
    }
    function redo(){
        endColor();cancelTextureJob();const action=history.current.future.pop();if(!action)return;
        history.current.past.push(action);mask.current=copyCanvas(action.after);restoreActionTexture(action.afterTexture,action.afterScale);restoreCropHistory(action,true);render();setVersion(v=>v+1);setNotice("");
    }
    function close(){
        // Closing cancels an uncompleted stroke or in-flight automatic inference,
        // while preserving completed edits. No global apply button is needed.
        alive.current=false;cropDrag.current=null;cropSession.current=null;stopScroll();pending.current?.abort();pending.current=null;cancelTextureJob();
        if(single.current?.before)mask.current=single.current.before;
        single.current=null;flushColor();cancelColorJob();color.current=null;
        if(edited.current||resized.current){
            const m=copyCanvas(mask.current!);const image=composite(m);onApply({...source,mask:m,texture:texture.current,textureScale:textureAmount.current,texturePreviewMask:textureCache.current.get(texture.current+":"+textureAmount.current)},image);
        }else onClose();
    }
    async function automatic(){
        endColor();if(pending.current)return;
        setMode("background");setBackgroundMode("auto");setNotice("");
        const controller=new AbortController();pending.current=controller;setBusy(true);
        const before=copyCanvas(mask.current!);
        try{
            await new Promise(resolve=>window.setTimeout(resolve,30));
            if(controller.signal.aborted)return;
            const simple=copyCanvas(before);
            const cut=hasUniformPrintBorder(source.original)?connectedColorCut(source.original,simple,12):{ok:false,changed:0};
            const stats=printQuality(applyMask(source.original,simple),source.pixels,widthMm,heightMm);
            let result:HTMLCanvasElement;
            if(cut.ok&&!cut.changed){setNotice("Однотонный фон уже удалён. Можно выбрать другую область по цвету.");return;}
            if(cut.ok&&cut.changed&&!stats.empty){result=simple;}
            else{
                setNotice("Распознаём объект…");
                const predicted=await segmentPrintMask(source.original,before,controller.signal);
                if(!predicted.changed){setNotice("Фон не найден. Попробуйте выбрать область по цвету.");return;}
                result=predicted.mask;
            }
            if(!alive.current||controller.signal.aborted)return;
            mask.current=result;record(before,result,"background");render();setNotice("Фон удалён.");
        }catch{
            if(!controller.signal.aborted&&alive.current)setNotice("Не удалось уверенно отделить фон. Попробуйте режим «Вручную».");
        }finally{if(pending.current===controller)pending.current=null;if(alive.current)setBusy(false);}
    }
    function choose(next:Tool){
        if(busy)return;
        if(mode==="texture")cancelTextureJob();
        if(mode==="crop")leaveCrop();else if(next==="crop")beginCrop();
        textureAction.current=null;
        if(next==="background"){endColor();setNotice("");if(mode==="background")setMode(null);else{setMode("background");setBackgroundMode("auto");}return;}
        endColor();setMode(prev=>prev===next?null:next);setNotice("");
    }
    function chooseBackground(next:"auto"|"color"){
        if(busy)return;
        endColor();setBackgroundMode(next);setNotice("");
    }
    function position(p:Point){
        const r=canvas.current!.getBoundingClientRect();
        return {x:clamp((p.x-r.left)*source.original.width/r.width,0,source.original.width-1),y:clamp((p.y-r.top)*source.original.height/r.height,0,source.original.height-1)};
    }
    function eligible(p:Point){const r=canvas.current!.getBoundingClientRect();return p.x>=r.left&&p.x<=r.right&&p.y>=r.top&&p.y<=r.bottom;}
    function dab(p:Point){
        const m=mask.current!,ctx=m.getContext("2d")!,r=brushRef.current/100*Math.min(m.width,m.height)*.26;
        const gradient=ctx.createRadialGradient(p.x,p.y,r*.9,p.x,p.y,r);
        gradient.addColorStop(0,"#fff");gradient.addColorStop(1,"#ffffff00");
        ctx.save();ctx.globalCompositeOperation=mode==="erase"?"destination-out":"source-over";ctx.fillStyle=gradient;
        ctx.fillRect(p.x-r,p.y-r,2*r,2*r);ctx.restore();
    }
    function cancelSingle(){
        if(cropDrag.current){updateCrop(cropDrag.current.rect);cropDrag.current=null;}
        if(single.current?.before){mask.current=single.current.before;render(true,false);}else if(single.current)render(false,false);
        single.current=null;
    }
    function start(event:PointerEvent<HTMLDivElement>){
        if(event.button!==0||busy||pointers.current.size>=2)return;
        stopScroll();event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);
        const p={x:event.clientX,y:event.clientY};pointers.current.set(event.pointerId,p);
        if(pointers.current.size===2){
            cancelSingle();pinched.current=true;const [a,b]=Array.from(pointers.current.values());
            pinch.current={distance:Math.max(1,dist(a,b)),mid:midpoint(a,b),view:viewRef.current};return;
        }
        if(mode==="crop"&&cropSession.current){
            const handle=cropHandleAt(p),r=canvas.current!.getBoundingClientRect(),rect=cropSession.current.rect;
            if(handle)cropDrag.current={id:event.pointerId,handle,start:rawCropPoint(p),rect:{...rect},
                minW:Math.min(rect.right-rect.left,Math.max(3,source.original.width*32/r.width)),
                minH:Math.min(rect.bottom-rect.top,Math.max(3,source.original.height*32/r.height))};
        }
        pinched.current=false;single.current={id:event.pointerId,start:p,last:position(p),initial:position(p),before:null,eligible:eligible(p),scrollStart:body.current?.scrollTop??0,scrolling:false,motion:motionSample(p.x,p.y,event.timeStamp)};
    }
    function move(event:PointerEvent<HTMLDivElement>){
        if(!pointers.current.has(event.pointerId))return;
        const p={x:event.clientX,y:event.clientY};pointers.current.set(event.pointerId,p);
        if(pinch.current&&pointers.current.size===2){
            const [a,b]=Array.from(pointers.current.values()),m=midpoint(a,b),s=pinch.current,r=stage.current!.getBoundingClientRect();
            const scale=clamp(s.view.scale*dist(a,b)/s.distance,1,6),ratio=scale/s.view.scale;
            const cx=r.x+r.width/2,cy=r.y+r.height/2;
            updateView({scale,x:m.x-cx-(s.mid.x-cx-s.view.x)*ratio,y:m.y-cy-(s.mid.y-cy-s.view.y)*ratio});return;
        }
        const s=single.current;if(!s||s.id!==event.pointerId||pinched.current)return;
        // A single-finger vertical swipe scrolls from the artwork area by default.
        // Active raster tools keep exclusive control of the image for drawing/crop.
        const drawing=mode==="erase"||mode==="restore"||mode==="crop";
        if(!drawing){
            updateMotion(s.motion,p.x,p.y,event.timeStamp);
            if(!s.scrolling&&Math.abs(p.y-s.start.y)>6&&Math.abs(p.y-s.start.y)>=Math.abs(p.x-s.start.x)*.8)s.scrolling=true;
            if(s.scrolling&&body.current)body.current.scrollTop=s.scrollStart-(p.y-s.start.y);
            return;
        }
        if(mode==="crop"){if(cropDrag.current?.id===event.pointerId&&dist(s.start,p)>=2)dragCrop(p);return;}
        if(!s.eligible)return;
        if(dist(s.start,p)<4&&!s.before)return;
        const point=position(p);
        if(mode!=="erase"&&mode!=="restore")return;
        if(!s.before){s.before=copyCanvas(mask.current!);mask.current=copyCanvas(mask.current!);dab(s.initial);}
        const count=Math.max(1,Math.ceil(dist(s.last,point)/Math.max(1,brushRef.current*.12)));
        for(let i=1;i<=count;i++)dab({x:s.last.x+(point.x-s.last.x)*i/count,y:s.last.y+(point.y-s.last.y)*i/count});
        s.last=point;render(false,false);
    }
    function finish(event:PointerEvent<HTMLDivElement>,cancel=false){
        if(!pointers.current.delete(event.pointerId))return;
        if(pinched.current){if(pointers.current.size<2)pinch.current=null;if(!pointers.current.size)pinched.current=false;return;}
        const s=single.current;if(!s||s.id!==event.pointerId)return;single.current=null;
        if(mode==="crop"&&cropDrag.current?.id===event.pointerId){
            const drag=cropDrag.current;
            if(cancel)updateCrop(drag.rect);
            else {dragCrop({x:event.clientX,y:event.clientY});commitCrop(drag.rect);}
            cropDrag.current=null;return;
        }
        if(cancel){if(s.before){mask.current=s.before;render();}else render(false,false);return;}
        if(s.scrolling){
            const scroll=body.current,velocity=releaseVelocity(s.motion,"y",event.timeStamp);
            if(scroll&&Math.abs(velocity)>=.12)scrollCoast.current=nativeGlide(scroll,"y",velocity,()=>{scrollCoast.current=null},280);
            return;
        }
        if(!s.eligible||!mode)return;
        const p=position({x:event.clientX,y:event.clientY});
        if(mode==="background"&&backgroundMode==="color"&&dist(s.start,{x:event.clientX,y:event.clientY})<10){chooseColor(p);return;}
        if(mode==="erase"||mode==="restore"){
            const before=s.before??copyCanvas(mask.current!);
            if(!s.before){mask.current=copyCanvas(mask.current!);dab(p);}
            record(before,copyCanvas(mask.current!),mode);render();return;
        }

    }
    return <div className={styles.inlinePanel} data-editor-version="context-4">
        <section className={styles.inlineSheet} role="region" aria-label="Редактирование принта">
            <header className={styles.inlineHeader}>
                <button ref={backButton} type="button" className={styles.close} aria-label="Вернуться к лекалам" onClick={close}><ArrowLeft size={20}/></button>
                <div className={styles.editorHeading}><h2>Настройки принта</h2><p className={styles.name}>{name}</p></div>
                <div className={styles.headerQuality} data-print-quality={quality.level}>
                    <button className={styles.qualityToggle} type="button" aria-expanded={qualityDetails} onClick={()=>setQualityDetails(v=>!v)}>
                        <i className={styles.dot} data-level={quality.level}/><strong>{quality.level==="good"?"Чёткость достаточная":quality.level==="warn"?"Может быть нечётким":quality.level==="bad"?(quality.empty?"Принт пуст":"Нужно изменить размер"):quality.label}</strong><ChevronDown size={12}/>
                    </button>
                    {onShrink && quality.dpi!==null && quality.dpi<250 && <button className={styles.shrink} type="button" disabled={busy} onClick={()=>{resized.current=true;onShrink();}}>Уменьшить</button>}
                </div>
            </header>
            {qualityDetails&&<p className={styles.qualityDetail}>{quality.dpi!==null?"Исходное разрешение: "+quality.dpi+" DPI. ":""}{quality.detail} Предварительная оценка, итоговая проверка перед печатью.</p>}
            <div className={styles.inlineBody} ref={body} onPointerDownCapture={stopScroll} onWheelCapture={stopScroll}>
            <div className={styles.preview}>
                <div ref={stage} className={styles.canvasBox} data-print-stage
                    onPointerDown={start} onPointerMove={move} onPointerUp={finish as (e:PointerEvent<HTMLDivElement>)=>void}
                    onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>finish(e,true)}>
                    <canvas ref={canvas} width={source.original.width} height={source.original.height} className={styles.canvas}
                      style={{aspectRatio:source.original.width+"/"+source.original.height,height:"auto",width:"auto",cursor:mode?"crosshair":"default",transform:"translate3d("+view.x+"px,"+view.y+"px,0) scale("+view.scale+")"}}/>
                    {mode==="crop"&&cropBox&&<div className={styles.cropFrame} data-crop-frame
                        style={{left:cropBox.left,top:cropBox.top,width:cropBox.width,height:cropBox.height}} aria-hidden="true">
                        {(["nw","n","ne","e","se","s","sw","w"] as const).map(handle=><i key={handle} data-crop-handle={handle}/>)}
                    </div>}
                    {mode==="background"&&backgroundMode==="color"&&!sample&&<div className={styles.manualHint} data-manual-hint role="status">Коснитесь области изображения,<br/>которую нужно убрать</div>}
                    <div className={styles.canvasHistory} role="group" aria-label="История редактирования" onPointerDown={e=>e.stopPropagation()}>
                        <button type="button" aria-label="Отменить действие" disabled={!history.current.past.length||busy} onClick={undo}><Undo2 size={20}/></button>
                        <button type="button" aria-label="Повторить действие" disabled={!history.current.future.length||busy} onClick={redo}><Redo2 size={20}/></button>
                    </div>
                </div>
            </div>
            <div ref={tools} className={styles.tools} role="group" aria-label="Инструменты принта">
                <button type="button" disabled={busy} aria-pressed={mode==="background"} onClick={()=>choose("background")}><WandSparkles size={20}/>{busy?"Обработка…":"Удалить фон"}</button>
                <button type="button" disabled={busy} aria-pressed={mode==="erase"} onClick={()=>choose("erase")}><Eraser size={20}/>Ластик</button>
                <button type="button" disabled={busy} aria-pressed={mode==="restore"} onClick={()=>choose("restore")}><Brush size={20}/>Вернуть</button>
                <button type="button" disabled={busy} aria-pressed={mode==="crop"} onClick={()=>choose("crop")}><Crop size={20}/>Обрезать</button>
                <button type="button" disabled={busy} aria-pressed={mode==="texture"} onClick={()=>choose("texture")}><Scan size={20}/>Текстуры</button>
            </div>
            <div ref={context} className={styles.contextPanel} data-active-tool={mode||undefined} hidden={!mode}>
                {mode==="background"&&<>
                    <div className={styles.backgroundModes} role="group" aria-label="Способ удаления фона">
                        <button type="button" disabled={busy} aria-pressed={backgroundMode==="auto"} onClick={()=>chooseBackground("auto")}>Автоматически</button>
                        <button type="button" disabled={busy} aria-pressed={backgroundMode==="color"} onClick={()=>chooseBackground("color")}>Вручную</button>
                    </div>
                    {backgroundMode==="auto"?<>
                        <button className={styles.autoConfirm} type="button" disabled={busy} data-auto-confirm onClick={()=>void automatic()}>{busy?"Удаляем фон…":"Удалить фон"}</button>
                        <p className={styles.contextNote}>{busy?"Отделяем объект от фона.":"Для точной ручной правки выберите «Вручную»."}</p>
                    </>:<>
                        {sample&&<p className={styles.contextNote}>Настройте диапазон. Для нового выделения коснитесь другой области.</p>}
                        <label className={styles.rangeControl}>
                            <span className={styles.rangeTitle}><i data-color-sample style={{background:sampleColor??"transparent"}}/><strong>Диапазон цвета</strong></span>
                            <input aria-label="Диапазон цвета" type="range" min="1" max="75" value={range} disabled={!sample||colorComputing}
                                onPointerDown={()=>{rangeDragging.current=true;}} onPointerUp={releaseRange} onPointerCancel={releaseRange} onKeyUp={releaseRange} onBlur={releaseRange}
                                onChange={e=>tune(+e.target.value)}/>
                            <span className={styles.rangeLabels}><small>Точный</small><small>Шире</small></span>
                        </label>
                        {colorComputing&&<p className={styles.contextNote} role="status">Подбираем оттенки…</p>}
                    </>}
                </>}
                {(mode==="erase"||mode==="restore")&&<label className={styles.contextSlider}><span><strong>Размер кисти</strong><b>{radius}</b></span>
                    <input aria-label="Размер кисти" type="range" min="4" max="100" value={radius} onChange={e=>{brushRef.current=+e.target.value;setRadius(+e.target.value);}}/>
                </label>}
                {mode==="crop"&&<p className={styles.contextNote}>Потяните за угол или сторону рамки. Внутри рамку можно перемещать.</p>}
                {mode==="texture"&&<>
                    <div className={styles.textureRail} role="group" aria-label="Текстуры принта" aria-busy={textureBusy}>
                        {textureTiles.map(t=><button key={t.id} type="button" aria-pressed={preset===t.id} onClick={()=>chooseTexture(t.id)}>
                            <span className={styles.textureSample}><img src={t.image} alt="" draggable={false}/>{textureBusy&&preset===t.id&&<i className={styles.textureSpinner} aria-hidden="true"/>}</span><span>{t.label}</span>
                        </button>)}
                    </div>
                    {preset!=="none"&&<label ref={textureSizeControl} className={styles.contextSlider} data-texture-size-control><span><strong>Размер текстуры</strong><b>{textureSize}%</b></span>
                        <input aria-label="Размер текстуры" type="range" min="50" max="200" step="5" value={textureSize} onChange={event=>resizeTexture(+event.target.value)}/>
                        <span className={styles.rangeLabels}><small>Мельче</small><small>Крупнее</small></span>
                    </label>}
                    {textureBusy&&<p role="status" className={styles.contextNote}>Применяем текстуру…</p>}
                </>}
                {notice&&<p className={styles.contextNote} role="status">{notice}</p>}
            </div>
            </div>
        </section>
    </div>;
}
