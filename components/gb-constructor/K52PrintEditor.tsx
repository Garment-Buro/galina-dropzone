"use client";
import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from "react";
import {ArrowLeft,ChevronDown,Crop,Eraser,RotateCcw,Redo2,Undo2,WandSparkles,Brush,ZoomIn,Focus} from "lucide-react";
import {adjustableColorCut,applyMask,blankMask,connectedColorCut,copyCanvas,hasTransparentBackground,hasUniformPrintBorder,printQuality,segmentPrintMask,type PrintSource,type PrintQuality} from "@/lib/gb-constructor/pattern-renderer/print-preflight";
import styles from "./K52PrintEditor.module.css";

type Tool="erase"|"restore"|"crop"|"background";
type Point={x:number;y:number};
type View={scale:number;x:number;y:number};
type Action={before:HTMLCanvasElement;after:HTMLCanvasElement;kind:Tool|"reset"};
type ColorSettings={tolerance:number;hardness:number;strength:number};
const startView:View={scale:1,x:0,y:0};
const defaults:ColorSettings={tolerance:16,hardness:90,strength:100};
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
    const color=useRef<{seed:Point;action:Action}|null>(null);
    const colorRaf=useRef(0),lastSettings=useRef<ColorSettings>(defaults);
    const pending=useRef<AbortController|null>(null);
    const alive=useRef(true);
    const pointers=useRef(new Map<number,Point>());
    const single=useRef<{id:number;start:Point;last:Point;initial:Point;before:HTMLCanvasElement|null;eligible:boolean}|null>(null);
    const pinch=useRef<{distance:number;mid:Point;view:View}|null>(null);
    const pinched=useRef(false);
    const viewRef=useRef<View>(startView);
    const brushRef=useRef(24);
    const [mode,setMode]=useState<Tool|null>(null);
    const [backgroundMode,setBackgroundMode]=useState<"auto"|"color">("auto");
    const [sample,setSample]=useState(false);
    const [settings,setSettings]=useState<ColorSettings>(defaults);
    const [qualityDetails,setQualityDetails]=useState(false);
    const [radius,setRadius]=useState(24);
    const [notice,setNotice]=useState("");
    const [version,setVersion]=useState(0);
    const [busy,setBusy]=useState(false);
    const [view,setView]=useState<View>(startView);
    const [quality,setQuality]=useState(()=>initialQuality??printQuality(initialImage??applyMask(source.original,mask.current!),source.pixels,widthMm,heightMm));

    function render(emit=true,check=true,selection?:{a:Point;b:Point}){
        const result=applyMask(source.original,mask.current!);
        if(check)setQuality(printQuality(result,source.pixels,widthMm,heightMm));
        const target=canvas.current;
        if(target){
            const ctx=target.getContext("2d")!;
            ctx.clearRect(0,0,target.width,target.height);ctx.drawImage(result,0,0);
            if(selection){const {a,b}=selection;ctx.save();ctx.strokeStyle="#ffdb63";ctx.lineWidth=Math.max(2,target.width/240)/viewRef.current.scale;
                ctx.setLineDash([6,4]);ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.restore();}
        }
        if(emit)onPreview(result);
        return result;
    }
    useLayoutEffect(()=>{const target=canvas.current;
        if(target)target.getContext("2d")!.drawImage(initialImage??applyMask(source.original,mask.current!),0,0);
    },[]);
    useEffect(()=>{setQuality(printQuality(applyMask(source.original,mask.current!),source.pixels,widthMm,heightMm));},[widthMm,heightMm]);
    useEffect(()=>{
        alive.current=true;
        const timer=window.setTimeout(()=>backButton.current?.focus({preventScroll:true}),230);
        return()=>{alive.current=false;window.clearTimeout(timer);pending.current?.abort();cancelAnimationFrame(colorRaf.current);};
    },[]);
    useEffect(()=>{const handler=(ev:KeyboardEvent)=>{if(ev.key==="Escape"){ev.stopPropagation();close();}};document.addEventListener("keydown",handler);return()=>document.removeEventListener("keydown",handler);},[onClose]);
    useLayoutEffect(()=>{
        if(!mode)return;
        const frame=requestAnimationFrame(()=>{
            const scroll=body.current,bar=tools.current,panel=context.current;if(!scroll||!bar||!panel)return;
            const r=scroll.getBoundingClientRect(),end=panel.getBoundingClientRect().bottom;
            if(end>r.bottom-4)scroll.scrollTo({top:Math.max(0,scroll.scrollTop+bar.getBoundingClientRect().top-r.top-6),behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
        });
        return()=>cancelAnimationFrame(frame);
    },[mode,backgroundMode,sample]);
    function updateView(next:View){
        const box=stage.current,c=canvas.current;
        if(box&&c){const maxX=Math.max(0,(c.offsetWidth*next.scale-box.clientWidth)/2),maxY=Math.max(0,(c.offsetHeight*next.scale-box.clientHeight)/2);
            next={...next,x:clamp(next.x,-maxX,maxX),y:clamp(next.y,-maxY,maxY)};}
        viewRef.current=next;setView(next);
    }
    function resetView(){updateView(startView);}
    useEffect(()=>{
        const el=stage.current;if(!el)return;
        const wheel=(event:WheelEvent)=>{if(!event.ctrlKey&&!event.altKey)return;event.preventDefault();const r=el.getBoundingClientRect(),v=viewRef.current;
            const x=event.clientX-(r.left+r.width/2),y=event.clientY-(r.top+r.height/2),scale=clamp(v.scale*Math.exp(-event.deltaY*.004),1,6),ratio=scale/v.scale;
            updateView({scale,x:x-(x-v.x)*ratio,y:y-(y-v.y)*ratio});};
        el.addEventListener("wheel",wheel,{passive:false});return()=>el.removeEventListener("wheel",wheel);
    },[]);
    function record(before:HTMLCanvasElement,after:HTMLCanvasElement,kind:Action["kind"]){
        const action={before,after,kind};history.current.past=[...history.current.past.slice(-14),action];history.current.future=[];
        setVersion(v=>v+1);return action;
    }
    function flushColor(){
        if(colorRaf.current){cancelAnimationFrame(colorRaf.current);colorRaf.current=0;recalculateColor();}
    }
    function endColor(){flushColor();color.current=null;setSample(false);}
    function recalculateColor(){
        const selected=color.current;if(!selected)return;
        const s=lastSettings.current,result=adjustableColorCut(source.original,selected.action.before,selected.seed,s.tolerance,s.hardness,s.strength);
        mask.current=result.mask;selected.action.after=result.mask;render();setVersion(v=>v+1);
    }
    function tune(key:keyof ColorSettings,value:number){
        const next={...lastSettings.current,[key]:value};lastSettings.current=next;setSettings(next);
        if(!color.current||colorRaf.current)return;
        colorRaf.current=requestAnimationFrame(()=>{colorRaf.current=0;recalculateColor();});
    }
    function chooseColor(seed:Point){
        endColor();const before=copyCanvas(mask.current!),s=lastSettings.current,result=adjustableColorCut(source.original,before,seed,s.tolerance,s.hardness,s.strength);
        const action=record(before,result.mask,"background");
        color.current={seed,action};mask.current=result.mask;setSample(true);render();setNotice("");
    }
    function undo(){
        endColor();const action=history.current.past.pop();if(!action)return;
        history.current.future.push(action);mask.current=copyCanvas(action.before);render();setVersion(v=>v+1);setNotice("");
    }
    function redo(){
        endColor();const action=history.current.future.pop();if(!action)return;
        history.current.past.push(action);mask.current=copyCanvas(action.after);render();setVersion(v=>v+1);setNotice("");
    }
    function restoreOriginal(){
        endColor();const before=copyCanvas(mask.current!),after=blankMask(source.original);mask.current=after;record(before,after,"reset");render();setNotice("");
    }
    function close(){
        pending.current?.abort();cancelAnimationFrame(colorRaf.current);colorRaf.current=0;onClose();
    }
    async function automatic(){
        endColor();if(pending.current)return;
        setMode("background");setBackgroundMode("auto");setNotice("");
        if(hasTransparentBackground(applyMask(source.original,mask.current!))){setNotice("Фон уже прозрачный. Отдельный участок можно убрать по цвету.");return;}
        const controller=new AbortController();pending.current=controller;setBusy(true);
        const before=copyCanvas(mask.current!);
        try{
            await new Promise(resolve=>window.setTimeout(resolve,30));
            if(controller.signal.aborted)return;
            const simple=copyCanvas(before);
            const cut=hasUniformPrintBorder(source.original)?connectedColorCut(source.original,simple,12):{ok:false,changed:0};
            const stats=printQuality(applyMask(source.original,simple),source.pixels,widthMm,heightMm);
            let result:HTMLCanvasElement;
            if(cut.ok&&cut.changed&&!stats.empty){result=simple;}
            else{
                setNotice("Распознаём объект…");
                const predicted=await segmentPrintMask(source.original,before,controller.signal);
                if(!predicted.changed){setNotice("Не найден фон. Выберите участок по цвету.");return;}
                result=predicted.mask;
            }
            if(!alive.current||controller.signal.aborted)return;
            mask.current=result;record(before,result,"background");render();setNotice("");
        }catch{
            if(!controller.signal.aborted&&alive.current)setNotice("Не удалось уверенно отделить фон. Попробуйте режим «По цвету».");
        }finally{if(pending.current===controller)pending.current=null;if(alive.current)setBusy(false);}
    }
    function choose(next:Tool){
        if(busy)return;
        if(next==="background"){if(mode==="background"){endColor();setMode(null);}else void automatic();return;}
        endColor();setMode(prev=>prev===next?null:next);setNotice("");
    }
    function chooseBackground(next:"auto"|"color"){
        if(busy)return;
        if(next==="auto"){void automatic();}
        else{endColor();setBackgroundMode("color");setNotice("");}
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
        if(single.current?.before){mask.current=single.current.before;render(true,false);}else if(single.current)render(false,false);
        single.current=null;
    }
    function start(event:PointerEvent<HTMLDivElement>){
        if(event.button!==0||busy||pointers.current.size>=2)return;
        event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);
        const p={x:event.clientX,y:event.clientY};pointers.current.set(event.pointerId,p);
        if(pointers.current.size===2){
            cancelSingle();pinched.current=true;const [a,b]=Array.from(pointers.current.values());
            pinch.current={distance:Math.max(1,dist(a,b)),mid:midpoint(a,b),view:viewRef.current};return;
        }
        pinched.current=false;single.current={id:event.pointerId,start:p,last:position(p),initial:position(p),before:null,eligible:eligible(p)};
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
        const s=single.current;if(!s||s.id!==event.pointerId||pinched.current||!s.eligible||!mode)return;
        if(dist(s.start,p)<4&&!s.before)return;
        const point=position(p);
        if(mode==="crop"){render(false,false,{a:s.initial,b:point});return;}
        if(mode!=="erase"&&mode!=="restore")return;
        if(!s.before){s.before=copyCanvas(mask.current!);mask.current=copyCanvas(mask.current!);dab(s.initial);}
        const count=Math.max(1,Math.ceil(dist(s.last,point)/Math.max(1,brushRef.current*.12)));
        for(let i=1;i<=count;i++)dab({x:s.last.x+(point.x-s.last.x)*i/count,y:s.last.y+(point.y-s.last.y)*i/count});
        s.last=point;render(true,false);
    }
    function finish(event:PointerEvent<HTMLDivElement>,cancel=false){
        if(!pointers.current.delete(event.pointerId))return;
        if(pinched.current){if(pointers.current.size<2)pinch.current=null;if(!pointers.current.size)pinched.current=false;return;}
        const s=single.current;if(!s||s.id!==event.pointerId)return;single.current=null;
        if(cancel){if(s.before){mask.current=s.before;render();}else render(false,false);return;}
        if(!s.eligible||!mode)return;
        const p=position({x:event.clientX,y:event.clientY});
        if(mode==="background"&&backgroundMode==="color"&&dist(s.start,{x:event.clientX,y:event.clientY})<10){chooseColor(p);return;}
        if(mode==="erase"||mode==="restore"){
            const before=s.before??copyCanvas(mask.current!);
            if(!s.before){mask.current=copyCanvas(mask.current!);dab(p);}
            record(before,copyCanvas(mask.current!),mode);render();return;
        }
        if(mode==="crop"){
            const left=Math.min(p.x,s.initial.x),right=Math.max(p.x,s.initial.x),top=Math.min(p.y,s.initial.y),bottom=Math.max(p.y,s.initial.y);
            if(right-left<3||bottom-top<3){render(false,false);return;}
            const before=copyCanvas(mask.current!),m=copyCanvas(mask.current!),ctx=m.getContext("2d")!;
            ctx.clearRect(0,0,m.width,top);ctx.clearRect(0,bottom,m.width,m.height-bottom);
            ctx.clearRect(0,top,left,bottom-top);ctx.clearRect(right,top,m.width-right,bottom-top);
            mask.current=m;record(before,m,"crop");render();
        }
    }
    const last=history.current.past.at(-1);
    function slider(label:string,key:keyof ColorSettings,help:string){
        return <label className={styles.contextSlider} key={key}><span><strong>{label}</strong><b>{settings[key]}{key==="tolerance"?"":"%"}</b></span>
            <input aria-label={label} type="range" min={key==="tolerance"?1:0} max={key==="tolerance"?75:100} value={settings[key]} onChange={e=>tune(key,+e.target.value)}/>
            <small>{help}</small></label>;
    }

    return <div className={styles.inlinePanel} data-editor-version="context-2">
        <section className={styles.inlineSheet} role="region" aria-label="Редактирование принта">
            <header className={styles.inlineHeader}><button ref={backButton} type="button" className={styles.close} aria-label="Вернуться к лекалам" onClick={close}><ArrowLeft size={20}/></button><div><h2>Настройки принта</h2><p className={styles.name}>{name}</p></div><span className={styles.liveLabel}><i/> На модели</span></header>
            <div className={styles.qualityWrap} data-print-quality={quality.level}>
                <button className={styles.qualityToggle} type="button" aria-expanded={qualityDetails} onClick={()=>setQualityDetails(v=>!v)}>
                    <i className={styles.dot} data-level={quality.level}/><strong>{quality.level==="good"?"Чёткость достаточная":quality.level==="warn"?"Может быть нечётким":quality.level==="bad"?(quality.empty?"Принт пуст":"Нужно изменить размер"):quality.label}</strong><ChevronDown size={13}/>
                </button>
                {onShrink && quality.dpi!==null && quality.dpi<250 && <button className={styles.shrink} type="button" onClick={onShrink} disabled={busy}>Уменьшить</button>}
                {qualityDetails&&<p className={styles.hint}>{quality.dpi!==null?"Исходное разрешение: "+quality.dpi+" DPI. ":""}{quality.detail} Предварительная оценка, итоговая проверка перед печатью.</p>}
            </div>
            <div className={styles.inlineBody} ref={body}>
            <div className={styles.preview}>
                <div ref={stage} className={styles.canvasBox} data-print-stage
                    onPointerDown={start} onPointerMove={move} onPointerUp={finish as (e:PointerEvent<HTMLDivElement>)=>void}
                    onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>finish(e,true)}>
                    <canvas ref={canvas} width={source.original.width} height={source.original.height} className={styles.canvas}
                      style={{aspectRatio:source.original.width+"/"+source.original.height,height:"auto",width:"auto",cursor:mode?"crosshair":"default",transform:"translate3d("+view.x+"px,"+view.y+"px,0) scale("+view.scale+")"}}/>
                    <div className={styles.canvasHistory} role="group" aria-label="История редактирования" onPointerDown={e=>e.stopPropagation()}>
                        <button type="button" aria-label="Отменить действие" disabled={!history.current.past.length||busy} onClick={undo}><Undo2 size={20}/></button>
                        <button type="button" aria-label="Повторить действие" disabled={!history.current.future.length||busy} onClick={redo}><Redo2 size={20}/></button>
                    </div>
                    <div className={styles.zoomBadge} onPointerDown={e=>e.stopPropagation()}>
                        <button type="button" aria-label="Увеличить изображение" onClick={()=>updateView({...viewRef.current,scale:Math.min(6,viewRef.current.scale*1.35)})}><ZoomIn size={17}/></button>
                        <button type="button" aria-label="Сбросить масштаб" onClick={resetView}><span>{Math.round(view.scale*100)}%</span><Focus size={14}/></button>
                    </div>
                </div>
            </div>
            <div ref={tools} className={styles.tools} role="group" aria-label="Инструменты принта">
                <button type="button" disabled={busy} aria-pressed={mode==="background"} onClick={()=>choose("background")}><WandSparkles size={20}/>{busy?"Обработка…":"Удалить фон"}</button>
                <button type="button" disabled={busy} aria-pressed={mode==="erase"} onClick={()=>choose("erase")}><Eraser size={20}/>Ластик</button>
                <button type="button" disabled={busy} aria-pressed={mode==="restore"} onClick={()=>choose("restore")}><Brush size={20}/>Вернуть</button>
                <button type="button" disabled={busy} aria-pressed={mode==="crop"} onClick={()=>choose("crop")}><Crop size={20}/>Обрезать</button>
            </div>
            <div ref={context} className={styles.contextPanel} data-active-tool={mode||undefined} hidden={!mode}>
                {mode==="background"&&<>
                    <div className={styles.backgroundModes} role="group" aria-label="Способ удаления фона">
                        <button type="button" disabled={busy} aria-pressed={backgroundMode==="auto"} onClick={()=>chooseBackground("auto")}>Автоматически</button>
                        <button type="button" disabled={busy} aria-pressed={backgroundMode==="color"} onClick={()=>chooseBackground("color")}>По цвету</button>
                    </div>
                    {backgroundMode==="auto"?<p className={styles.contextNote}>{busy?"Отделяем объект от фона.":"Для точной ручной правки выберите «По цвету»."}</p>:<>
                        <div className={styles.colorInstruction}><p className={styles.contextNote}>{sample?"Настройте последнее выделение.":"Коснитесь области изображения, которую нужно убрать."}</p>
                            {sample&&<button type="button" onClick={()=>body.current?.scrollTo({top:0,behavior:"smooth"})}>Другой участок</button>}
                        </div>
                        {sample&&<>
                            {slider("Похожие оттенки","tolerance","От выбранного цвета до похожих.")}
                            {slider("Чёткость края","hardness","Мягкий переход или чёткая граница.")}
                            {slider("Сила удаления","strength","Насколько прозрачной станет область.")}
                        </>}
                    </>}
                </>}
                {(mode==="erase"||mode==="restore")&&<label className={styles.contextSlider}><span><strong>Размер кисти</strong><b>{radius}</b></span>
                    <input aria-label="Размер кисти" type="range" min="4" max="100" value={radius} onChange={e=>{brushRef.current=+e.target.value;setRadius(+e.target.value);}}/>
                </label>}
                {mode==="crop"&&<><p className={styles.contextNote}>Проведите рамку вокруг нужной части изображения.</p>
                    <button className={styles.cropReset} type="button" disabled={last?.kind!=="crop"} onClick={undo}><RotateCcw size={15}/> Сбросить кадрирование</button></>}
                {notice&&<p className={styles.contextNote} role="status">{notice}</p>}
            </div>
            </div>
            <footer className={styles.footer}><button type="button" className={styles.undo} aria-label="Восстановить исходник" disabled={busy} onClick={restoreOriginal}><RotateCcw size={20}/></button>
                <button type="button" className={styles.apply} disabled={busy||quality.empty} onClick={()=>{endColor();const m=copyCanvas(mask.current!);onApply({...source,mask:m},applyMask(source.original,m));}}>Применить</button>
            </footer>
        </section>
    </div>;
}
