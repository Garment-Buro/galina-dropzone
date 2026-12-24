"use client";
import {useEffect,useRef,useState,type PointerEvent,type ReactNode} from "react";
import {ArrowLeft,ChevronDown,ChevronUp,Crop,Eraser,RotateCcw,Undo2,WandSparkles,Brush,ScanLine} from "lucide-react";
import {applyMask,blankMask,cleanFaintAlpha,connectedColorCut,copyCanvas,printQuality,type PrintSource,type PrintQuality} from "@/lib/gb-constructor/pattern-renderer/print-preflight";
import styles from "./K52PrintEditor.module.css";

type Tool="erase"|"restore"|"crop"|"wand";
type Point={x:number;y:number};
export function K52PrintEditor({source,name,widthMm,heightMm,onClose,onApply,placement,onShrink,onPreview,initialImage,initialQuality}:{
    source:PrintSource;name:string;widthMm:number;heightMm:number;initialImage?:HTMLCanvasElement;initialQuality?:PrintQuality;
    placement?:ReactNode;onShrink?:()=>void;onPreview:(image:HTMLCanvasElement)=>void;onClose:()=>void;onApply:(source:PrintSource,image:HTMLCanvasElement)=>void;
}){
    const mask=useRef<HTMLCanvasElement|null>(null);
    if(!mask.current)mask.current=source.mask?copyCanvas(source.mask):blankMask(source.original);
    const preview=useRef<HTMLCanvasElement>(null);
    const backButton=useRef<HTMLButtonElement>(null);
    const firstPaint=useRef(true);
    const sentPreview=useRef(false);
    const stage=useRef<HTMLDivElement>(null);
    const past=useRef<HTMLCanvasElement[]>([]);
    const stroke=useRef<{id:number;start:Point;last:Point}|null>(null);
    const [mode,setMode]=useState<Tool|null>(null);
    const [tab,setTab]=useState<"image"|"placement">("image");
    const [qualityDetails,setQualityDetails]=useState(false);
    const [before,setBefore]=useState(false);
    const [advanced,setAdvanced]=useState(false);
    const [radius,setRadius]=useState(24);
    const [hardness,setHardness]=useState(85);
    const [tolerance,setTolerance]=useState(16);
    const [faint,setFaint]=useState(20);
    const [notice,setNotice]=useState("");
    const [version,setVersion]=useState(0);
    const [busy,setBusy]=useState(false);
    const [quality,setQuality]=useState(()=>initialQuality ?? printQuality(initialImage ?? (source.mask?applyMask(source.original,mask.current!):source.original),source.pixels,widthMm,heightMm));
    const redraw=(updateQuality=false,selection?:{a:Point;b:Point},emitPreview=true)=>{
        const target=preview.current, m=mask.current;if(!m)return;
        const edited=version===0&&!stroke.current&&initialImage ? initialImage : applyMask(source.original,m);
        if(updateQuality)setQuality(printQuality(edited,source.pixels,widthMm,heightMm));
        const result=before&&tab==="image"?source.original:edited;
        if(emitPreview){sentPreview.current=true;onPreview(result);}
        if(!target)return;
        const ctx=target.getContext("2d")!;
        ctx.clearRect(0,0,target.width,target.height);ctx.drawImage(result,0,0);
        if(selection){const {a,b}=selection;ctx.save();ctx.strokeStyle="#d8ac5e";ctx.lineWidth=Math.max(2,target.width/240);ctx.setLineDash([6,4]);ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.restore();}
    };
    useEffect(()=>{
        if(firstPaint.current){
            firstPaint.current=false;
            const target=preview.current;
            if(target)target.getContext("2d")!.drawImage(initialImage??source.original,0,0);
            return;
        }
        // Opening the panel doesn't mutate the texture. Only an edit/comparison does.
        redraw(true,undefined,version>0||before||sentPreview.current);
    },[before,version,tab,widthMm,heightMm]);
    useEffect(()=>{
        const timer=window.setTimeout(()=>backButton.current?.focus({preventScroll:true}),230);
        return ()=>window.clearTimeout(timer);
    },[]);
    useEffect(()=>{const handler=(ev:KeyboardEvent)=>{if(ev.key==="Escape"){ev.stopPropagation();onClose();}};document.addEventListener("keydown",handler);return()=>document.removeEventListener("keydown",handler);},[onClose]);
    function saveHistory(){past.current=[...past.current.slice(-9),copyCanvas(mask.current!)];}
    function changed(){setBefore(false);setVersion(v=>v+1);}
    function choose(next:Tool){setBefore(false);setMode(prev=>prev===next?null:next);setNotice(next==="wand"?"Коснитесь области, которую нужно убрать.":next==="crop"?"Выделите прямоугольник; всё снаружи будет скрыто.":"");}
    function undo(){const last=past.current.pop();if(last){mask.current=last;changed();setNotice("");}}
    function pos(event:PointerEvent<HTMLCanvasElement>):Point{
        const r=event.currentTarget.getBoundingClientRect();
        return {x:Math.min(source.original.width-1,Math.max(0,(event.clientX-r.left)*source.original.width/r.width)),y:Math.min(source.original.height-1,Math.max(0,(event.clientY-r.top)*source.original.height/r.height))};
    }
    function dab(p:Point){
        const m=mask.current!,ctx=m.getContext("2d")!,r=radius/100* Math.min(m.width,m.height)*.26;
        const gradient=ctx.createRadialGradient(p.x,p.y,r*hardness/100,p.x,p.y,r);
        gradient.addColorStop(0,"#fff");gradient.addColorStop(1,"#ffffff00");
        ctx.save();ctx.globalCompositeOperation=mode==="erase"?"destination-out":"source-over";ctx.fillStyle=gradient;
        ctx.fillRect(p.x-r,p.y-r,2*r,2*r);ctx.restore();
    }
    function start(event:PointerEvent<HTMLCanvasElement>){
        if(!mode||before||busy)return;
        event.preventDefault();const p=pos(event);saveHistory();
        if(mode==="wand"){const cut=connectedColorCut(source.original,mask.current!,tolerance,p);
            if(!cut.changed){past.current.pop();setNotice("В этой области нечего удалить.");}else{changed();setNotice("");}return;}
        event.currentTarget.setPointerCapture(event.pointerId);stroke.current={id:event.pointerId,start:p,last:p};
        if(mode!=="crop"){dab(p);redraw(false);}
    }
    function move(event:PointerEvent<HTMLCanvasElement>){
        const s=stroke.current;if(!s||s.id!==event.pointerId)return;const p=pos(event);
        if(mode==="crop"){redraw(false,{a:s.start,b:p},false);return;}
        const dist=Math.hypot(p.x-s.last.x,p.y-s.last.y);
        const count=Math.max(1,Math.ceil(dist/Math.max(1,radius*.14)));
        for(let i=1;i<=count;i++)dab({x:s.last.x+(p.x-s.last.x)*i/count,y:s.last.y+(p.y-s.last.y)*i/count});
        s.last=p;redraw(false);
    }
    function finish(event:PointerEvent<HTMLCanvasElement>,cancel=false){
        const s=stroke.current;if(!s||s.id!==event.pointerId)return;stroke.current=null;
        if(cancel){const last=past.current.pop();if(last)mask.current=last;changed();return;}
        if(mode==="crop"){const p=pos(event),m=mask.current!,ctx=m.getContext("2d")!;
            const left=Math.min(p.x,s.start.x),right=Math.max(p.x,s.start.x),top=Math.min(p.y,s.start.y),bottom=Math.max(p.y,s.start.y);
            if(right-left<3||bottom-top<3){past.current.pop();redraw();return;}
            ctx.clearRect(0,0,m.width,top);ctx.clearRect(0,bottom,m.width,m.height-bottom);
            ctx.clearRect(0,top,left,bottom-top);ctx.clearRect(right,top,m.width-right,bottom-top);
        }changed();
    }
    function automatic(){
        saveHistory();setBusy(true);setMode(null);setBefore(false);setNotice("");
        // Yield one paint before the bounded 960px local operation.
        window.setTimeout(()=>{try{const result=connectedColorCut(source.original,mask.current!,tolerance);
            if(!result.ok){past.current.pop();setNotice("Фон неоднородный или уже прозрачный. Используйте ластик либо удаление по цвету.");}
            else if(!result.changed){past.current.pop();setNotice("Подходящий фон не найден.");}
            else changed();
        }finally{setBusy(false);}},20);
    }
    function cleanup(){saveHistory();const n=cleanFaintAlpha(source.original,mask.current!,faint);if(!n){past.current.pop();setNotice("Слабых полупрозрачных пикселей нет.");}else{changed();setNotice("Слабые полупрозрачные пиксели скрыты.");}}
    return <div className={styles.inlinePanel} data-tab={tab}>
        <section className={styles.inlineSheet} role="region" aria-label="Редактирование принта">
            <header className={styles.inlineHeader}><button ref={backButton} type="button" className={styles.close} aria-label="Вернуться к лекалам" onClick={onClose}><ArrowLeft size={18}/></button><div><h2>Настройки принта</h2><p className={styles.name}>{name}</p></div><span className={styles.liveLabel}><i/> На модели</span></header>
            {placement && <div className={styles.editorTabs} role="group" aria-label="Раздел настроек принта">
                <button type="button" aria-pressed={tab==="image"} onClick={()=>setTab("image")}>Изображение</button>
                <button type="button" aria-pressed={tab==="placement"} onClick={()=>{setTab("placement");setMode(null);}}>Размер и положение</button>
            </div>}
            <div className={styles.qualityWrap} data-print-quality={quality.level}>
                <button className={styles.qualityToggle} type="button" aria-expanded={qualityDetails} onClick={()=>setQualityDetails(v=>!v)}>
                    <i className={styles.dot} data-level={quality.level}/><strong>{quality.level==="good"?"Чёткость достаточная":quality.level==="warn"?"Может быть нечётким":quality.level==="bad"?(quality.empty?"Принт пуст":"Нужно исправить размер"):quality.label}</strong><ChevronDown size={13}/>
                </button>
                {onShrink && quality.dpi!==null && quality.dpi<250 && <button className={styles.shrink} type="button" onClick={onShrink}>Уменьшить</button>}
                {qualityDetails&&<p className={styles.hint}>{quality.dpi!==null? "Исходное разрешение: "+quality.dpi+" DPI. ":""}{quality.detail} Предварительная оценка, итоговая проверка перед печатью.</p>}
            </div>
            <div className={styles.inlineBody}>{tab==="placement"?<div className={styles.placementPanel}>{placement}</div>:<>
            <div className={styles.preview}>
                <div ref={stage} className={styles.canvasBox}>
                    <canvas ref={preview} width={source.original.width} height={source.original.height} className={styles.canvas}
                      style={{aspectRatio:source.original.width+"/"+source.original.height,height:"auto",width:"auto",cursor:mode?"crosshair":"default"}}
                      onPointerDown={start} onPointerMove={move} onPointerUp={finish as (e:PointerEvent<HTMLCanvasElement>)=>void} onPointerCancel={e=>finish(e,true)}/>
                    <div className={styles.compare} role="group" aria-label="Сравнить результат"><button type="button" aria-pressed={before} onClick={()=>setBefore(true)}>До</button><button type="button" aria-pressed={!before} onClick={()=>setBefore(false)}>После</button></div>
                </div>
            </div>
            <div className={styles.tools}>
                <button type="button" disabled={busy} onClick={automatic}><WandSparkles size={20}/>{busy?"Обработка…":"Автофон"}</button>
                <button type="button" aria-pressed={mode==="erase"} onClick={()=>choose("erase")}><Eraser size={20}/>Ластик</button>
                <button type="button" aria-pressed={mode==="restore"} onClick={()=>choose("restore")}><Brush size={20}/>Вернуть</button>
                <button type="button" aria-pressed={mode==="crop"} onClick={()=>choose("crop")}><Crop size={20}/>Обрезать</button>
            </div>
            {(mode==="erase"||mode==="restore")&&<label className={styles.control}>Кисть<input type="range" min="4" max="100" value={radius} onChange={e=>setRadius(+e.target.value)}/><span>{radius}</span></label>}
            <button type="button" className={styles.more} aria-expanded={advanced} onClick={()=>setAdvanced(v=>!v)}>Дополнительные настройки {advanced?<ChevronUp size={16}/>:<ChevronDown size={16}/>}</button>
            {advanced&&<div className={styles.advanced}>
                <button type="button" aria-pressed={mode==="wand"} onClick={()=>choose("wand")}><WandSparkles size={17}/>Удалить область по цвету</button>
                <label className={styles.control}>Допуск<input type="range" min="3" max="60" value={tolerance} onChange={e=>setTolerance(+e.target.value)}/><span>{tolerance}</span></label>
                <label className={styles.control}>Жёсткость<input type="range" min="0" max="99" value={hardness} onChange={e=>setHardness(+e.target.value)}/><span>{hardness}%</span></label>
                <label className={styles.control}>Слабая прозрачность<input type="range" min="1" max="70" value={faint} onChange={e=>setFaint(+e.target.value)}/><span>{faint}</span></label>
                <button type="button" onClick={cleanup}><ScanLine size={17}/>Очистить слабые края</button>
                <p className={styles.hint}>Мягкие переходы сохраняются до допечатной подготовки. Полная производственная проверка выполняется отдельно.</p>
            </div>}
            {notice&&<p className={styles.hint} role="status">{notice}</p>}
            </>}</div>
            {(tab==="image"||version>0)&&<footer className={styles.footer}>{tab==="image"&&<><button type="button" className={styles.undo} aria-label="Отменить действие" disabled={!past.current.length||busy} onClick={undo}><Undo2 size={19}/></button>
                <button type="button" className={styles.undo} aria-label="Восстановить исходник" disabled={busy} onClick={()=>{saveHistory();mask.current=blankMask(source.original);changed();setNotice("");}}><RotateCcw size={19}/></button></>}
                <button type="button" className={styles.apply} disabled={busy||quality.empty} onClick={()=>{const m=copyCanvas(mask.current!);onApply({...source,mask:m},applyMask(source.original,m));}}>Применить</button>
            </footer>}
        </section>
    </div>;
}