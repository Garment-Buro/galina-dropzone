"use client";

import {useCallback,useEffect,useLayoutEffect,useRef,useState, type CSSProperties,type PointerEvent as ReactPointerEvent} from "react";
import Link from "next/link";
import {Search,ChevronDown,ChevronUp} from "lucide-react";
import {GarmentBuroCatalog,figmaSample,type GBEntry,type CatalogAnchor} from "./GarmentBuroCatalog";
import {GarmentBuroProduct} from "./GarmentBuroProduct";
import {GarmentBuroEventChat,type GBEvent} from "./GarmentBuroEventChat";
import styles from "./GarmentBuroHome.module.css";
import {gbSquirclePath} from "@/lib/gb-squircle";
import {bentoStages,bentoTarget,bentoSpring,bentoGestureVelocity,clamp01} from "@/lib/gb-swipe-motion";

const asset=(file:string)=>"/gb-home/"+file.replace(/\.png$/,".webp");
const constructor="/constructor?mode=partner&productId=6&preview=k52&chooseBlank=1";
const campaigns=[
  {file:"campaign-snow.png",height:"276.78%",top:"-150.35%"},
  {file:"campaign-dark.png",height:"211.66%",top:"-105.68%"},
  {file:"campaign-blue.png",height:"100%",top:"0%"}
];
const communities=[
  {name:"Light Running",image:"light-running.png"},
  {name:"Horse Community",image:"horse.png"},
  {name:"Horse Community",image:"horse.png"}
];
const eventDays=["ВС","ПН","ВТ","СР","ЧТ","ПТ","СБ"];
const figmaEvents=[
  {id:"running",name:"Пробежка в Москве",time:"08:00",place:"Парк Горького",image:"light-running.png"},
  {id:"carnival",name:"Carnival Night",time:"22:00",place:"Москва",image:"campaign-dark.png"}
];
const avatars=["avatar-liza.png","avatar-middle.png","avatar-right.png"];

function CardHeader({title}:{title:string}){
  return <div className={styles.cardHeader}><h2>{title}</h2><img src={asset("open.svg")} alt="" width={28} height={28}/></div>;
}
function Picture({file,className,alt=""}:{file:string;className?:string;alt?:string}){
  return <img className={className} src={asset(file)} alt={alt} draggable={false}/>;
}
export function GarmentBuroHome(){
  const [slide,setSlide]=useState(0);
  const [bentoPage,setBentoPage]=useState(0);
  const [eventDay,setEventDay]=useState(11);
  const [eventsExpanded,setEventsExpanded]=useState(false);
  const [chatEvent,setChatEvent]=useState<GBEvent|null>(null);
  const [chatOrigin,setChatOrigin]=useState(474);
  const eventTrigger=useRef<HTMLElement|null>(null);
  const lowerScroll=useRef<HTMLDivElement>(null);
  const lowerGesture=useRef<{id:number;x:number;y:number;base:number;progress:number;drag:boolean;samples:{p:number;t:number}[];interrupted:boolean;resumePage:number}|null>(null);
  const lowerSuppressClick=useRef(0);
  const lowerProgress=useRef(0),lowerAnimation=useRef(0),lowerVelocity=useRef(0),lowerTarget=useRef(0);
  const writeBentoProgress=(value:number)=>{
    const p=clamp01(value),el=lowerScroll.current,stages=bentoStages(p);
    lowerProgress.current=p;
    if(el){el.style.setProperty("--bento-progress",String(p));el.style.setProperty("--squeeze",String(stages.squeeze));el.style.setProperty("--calendar-slide",String(stages.slide));}
  };
  const cancelBentoMotion=()=>{if(lowerAnimation.current)cancelAnimationFrame(lowerAnimation.current);lowerAnimation.current=0;};
  const switchBento=(page:number,initialVelocity=lowerVelocity.current)=>{
    const el=lowerScroll.current;if(!el)return;
    cancelBentoMotion();lowerTarget.current=page;
    const from=lowerProgress.current;
    el.dataset.bentoDragging="true";setBentoPage(page);
    if(page===1)setEventsExpanded(true);
    const finish=()=>{writeBentoProgress(page);lowerAnimation.current=0;lowerVelocity.current=0;el.dataset.bentoDragging="false";if(page===0)setEventsExpanded(false);};
    if(matchMedia("(prefers-reduced-motion: reduce)").matches||Math.abs(page-from)<.002){finish();return;}
    const start=performance.now();
    const tick=(now:number)=>{
      const state=bentoSpring(from,page,initialVelocity,(now-start)/1000);
      lowerVelocity.current=state.velocity;writeBentoProgress(state.position);
      if(state.done)finish();else lowerAnimation.current=requestAnimationFrame(tick);
    };
    lowerAnimation.current=requestAnimationFrame(tick);
  };
  useEffect(()=>()=>cancelAnimationFrame(lowerAnimation.current),[]);
  const bentoPointerDown=(e:ReactPointerEvent<HTMLDivElement>)=>{
    if(e.button!==0||!e.isPrimary)return;
    const interrupted=Boolean(lowerAnimation.current);
    const base=lowerProgress.current,t=performance.now();
    // A new touch interrupts an in-flight transition; a tap without a
    // horizontal drag resumes toward the old target, never freezes halfway.
    cancelBentoMotion();lowerVelocity.current=0;
    lowerGesture.current={id:e.pointerId,x:e.clientX,y:e.clientY,base,progress:base,drag:false,samples:[{p:base,t}],interrupted,resumePage:lowerTarget.current};
  };
  const bentoPointerMove=(e:ReactPointerEvent<HTMLDivElement>)=>{
    const g=lowerGesture.current,el=lowerScroll.current;
    if(!g||!el||e.pointerId!==g.id)return;
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(!g.drag){
      if(Math.abs(dx)<9||Math.abs(dx)<Math.abs(dy)*1.25)return;
      g.drag=true;el.dataset.bentoDragging="true";el.setPointerCapture(e.pointerId);
      if(dx<0&&g.base<.5)setEventsExpanded(true);
    }
    const progress=clamp01(g.base-dx/(el.clientWidth*.68)),t=performance.now();
    g.progress=progress;g.samples.push({p:progress,t});g.samples=g.samples.filter(s=>t-s.t<=140);writeBentoProgress(progress);
    lowerVelocity.current=bentoGestureVelocity(g.samples,t);
  };
  const bentoPointerEnd=(e:ReactPointerEvent<HTMLDivElement>,cancel=false)=>{
    const g=lowerGesture.current,el=lowerScroll.current;
    if(!g||!el||e.pointerId!==g.id)return;
    lowerGesture.current=null;
    if(!g.drag){if(g.interrupted)switchBento(g.resumePage,0);return;}
    lowerSuppressClick.current=Date.now()+320;
    if(el.hasPointerCapture(e.pointerId))el.releasePointerCapture(e.pointerId);
    const velocity=cancel?0:bentoGestureVelocity(g.samples,performance.now());
    const target=cancel?g.resumePage:bentoTarget(g.progress,velocity);
    switchBento(target,velocity);
  };

  const [phase,setPhase]=useState<"closed"|"prepare"|"opening"|"open"|"closing">("closed");
  const open=phase!=="closed",morph=phase==="prepare"||phase==="opening"||phase==="closing";
  const motionFrame=useRef(0);
  const closeScroll=useRef<number|null>(null);
  useLayoutEffect(()=>{if(phase==="closed"&&closeScroll.current!==null){window.scrollTo({top:closeScroll.current,behavior:"instant"});closeScroll.current=null;}},[phase]);
  const [anchor,setAnchor]=useState<CatalogAnchor|null>(null);
  const morphTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const logo=useRef<HTMLDivElement>(null);
  const [selected,setSelected]=useState<GBEntry|null>(null);
  const productTrigger=useRef<HTMLElement|null>(null);
  const productScroll=useRef(0);
  const suppressClick=useRef(0);
  const trigger=useRef<HTMLButtonElement>(null);
  const edgeFrames=useRef(new Map<HTMLCanvasElement,number>());
  const motionLock=useRef(false);
  const [query,setQuery]=useState("");
  const hero=useRef<HTMLDivElement>(null),heroImage=useRef<HTMLImageElement>(null),previewShape=useRef<HTMLDivElement>(null);
  const left=useRef<HTMLCanvasElement>(null),right=useRef<HTMLCanvasElement>(null),eventsEdge=useRef<HTMLCanvasElement>(null);
  const touch=useRef<{x:number;y:number}|null>(null);
  const campaign=campaigns[slide];
  useLayoutEffect(()=>{
    const el=previewShape.current;if(!el)return;
    const update=()=>{
      const w=el.clientWidth,h=el.clientHeight;
      if(w<1||h<1)return;
      const path=gbSquirclePath(w,h);
      el.style.clipPath=`path("${path}")`;
      const svg=el.querySelector<SVGSVGElement>("[data-squircle-rim]");
      svg?.setAttribute("viewBox",`0 0 ${w} ${h}`);
      svg?.querySelector("path")?.setAttribute("d",path);
    };
    update();const ro=new ResizeObserver(update);ro.observe(el);return()=>ro.disconnect();
  },[]);
  useEffect(()=>{
    // Pre-decode just the first visible cells while the home page is idle.
    const files=["campaign-underlay.webp","campaign-dark.webp","campaign-blue.webp","product.webp","horse.webp"];
    let canceled=false;
    const warm=async()=>{for(const file of files){if(canceled)return;const img=new Image();img.src="/gb-home/"+file;try{await img.decode()}catch{}}};
    const timer=setTimeout(()=>void warm(),350);
    return ()=>{canceled=true;clearTimeout(timer);};
  },[]);
  const paintContinuation=useCallback(()=>{
    const image=heroImage.current,host=hero.current;
    if(open||motionLock.current||!image||!host||!image.complete||!image.naturalWidth)return;
    const h=host.getBoundingClientRect(),r=image.getBoundingClientRect();
    let rw=r.width,rh=r.height,rx=r.left,ry=r.top;
    if(image.dataset.cover==="true"){
       const scale=Math.max(r.width/image.naturalWidth,r.height/image.naturalHeight);
       rw=image.naturalWidth*scale;rh=image.naturalHeight*scale;
       rx=r.left+(r.width-rw)/2;ry=r.top+(r.height-rh)/2;
    }
    const sx=image.naturalWidth/rw,sy=image.naturalHeight/rh;
    const y=Math.max(0,Math.min(image.naturalHeight-1,(h.bottom-10-ry)*sy));
    const sh=Math.max(1,Math.min(10*sy,image.naturalHeight-y));
    for(const canvas of [left.current,right.current,eventsEdge.current]){
      if(!canvas)continue;
      const cr=canvas.getBoundingClientRect();
      if(cr.width<1||cr.height<1)continue;
      const width=Math.round(cr.width),height=64;
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
      const ctx=canvas.getContext("2d");if(!ctx)continue;
      // The crop is taken at the logical x position of the tile on its page,
      // not at its temporarily offset position during a horizontal swipe.
      const pageRect=(canvas===eventsEdge.current?canvas.closest("."+styles.eventsTile):canvas.closest("[data-bento-page]"))?.getBoundingClientRect();
      const logicalX=pageRect?h.left+(cr.left-pageRect.left):cr.left;
      const x=Math.max(0,Math.min(image.naturalWidth-1,(logicalX-rx)*sx));
      const sw=Math.max(1,Math.min(cr.width*sx,image.naturalWidth-x));
      const key=campaign.file+":"+width+":"+x.toFixed(1)+":"+sw.toFixed(1);
      if(canvas.dataset.cropKey===key)continue;
      canvas.dataset.cropKey=key;
      const oldFrame=edgeFrames.current.get(canvas);
      if(oldFrame)cancelAnimationFrame(oldFrame);
      const next=document.createElement("canvas");next.width=width;next.height=height;
      next.getContext("2d")?.drawImage(image,x,y,sw,sh,0,0,width,height);
      const animate=canvas.dataset.source&&canvas.dataset.source!==campaign.file&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
      if(!animate){
        ctx.clearRect(0,0,width,height);ctx.drawImage(next,0,0);canvas.dataset.source=campaign.file;
      }else{
        const previous=document.createElement("canvas");previous.width=width;previous.height=height;
        previous.getContext("2d")?.drawImage(canvas,0,0);
        const start=performance.now();
        const tick=(now:number)=>{
          const progress=Math.min(1,(now-start)/480);
          ctx.clearRect(0,0,width,height);ctx.globalAlpha=1;ctx.drawImage(previous,0,0);
          ctx.globalAlpha=progress;ctx.drawImage(next,0,0);ctx.globalAlpha=1;
          if(progress<1)edgeFrames.current.set(canvas,requestAnimationFrame(tick));
          else {edgeFrames.current.delete(canvas);canvas.dataset.source=campaign.file;}
        };
        edgeFrames.current.set(canvas,requestAnimationFrame(tick));
      }
    }
  },[campaign.file,open]);
  useEffect(()=>{
    const ro=new ResizeObserver(paintContinuation);
    for(const el of [hero.current,left.current,right.current,eventsEdge.current])if(el)ro.observe(el);
    paintContinuation();
    return ()=>ro.disconnect();
  },[paintContinuation]);
  useEffect(()=>{
    if(open||selected||chatEvent)return;
    const id=setTimeout(()=>setSlide(n=>(n+1)%campaigns.length),4500);
    return ()=>clearTimeout(id);
  },[slide,open,selected,chatEvent]);
  useEffect(()=>()=>{for(const id of edgeFrames.current.values())cancelAnimationFrame(id);edgeFrames.current.clear();},[]);
  const advance=(direction:number)=>setSlide(n=>(n+direction+campaigns.length)%campaigns.length);
  const openCatalog=()=>{
    if(!hero.current||!logo.current||open)return;
    const rect=hero.current.getBoundingClientRect(),word=logo.current.getBoundingClientRect();
    const previousScroll=window.scrollY;
    const gap=rect.width<341?10:12;
    const targetY=word.top+previousScroll-20+word.height+12+42+gap;
    const dockTop=hero.current.closest("[data-gb-home]")?.querySelector("."+styles.dockHandle)?.getBoundingClientRect().top??window.innerHeight-70;
    const dockEnd=Math.min(dockTop+previousScroll,window.innerHeight-70);
    const expandedBottom=dockEnd-20;
    const gridShift=Math.max(0,expandedBottom-rect.bottom);
    const offset=Math.max(0,rect.top-targetY);
    setAnchor({file:campaign.file,imageHeight:campaign.height,imageTop:campaign.top,cover:slide===2,height:Math.round(rect.height-2),top:Math.round(rect.top+1),offset:Math.round(offset),gridOffset:Math.max(0,Math.round(gridShift-32)),gridShift:Math.round(gridShift),logoShift:20-previousScroll,previousScroll,dockShift:dockTop-dockEnd});
    // Freeze the old crop, position the final feed once, then animate just its clipping boundary.
    motionLock.current=true;for(const [canvas,frame] of edgeFrames.current){cancelAnimationFrame(frame);delete canvas.dataset.cropKey;}edgeFrames.current.clear();
    window.scrollTo({top:0,behavior:"instant"});
    if(morphTimer.current)clearTimeout(morphTimer.current);
    cancelAnimationFrame(motionFrame.current);
    if(matchMedia("(prefers-reduced-motion: reduce)").matches){setPhase("prepare");motionFrame.current=requestAnimationFrame(()=>setPhase("open"));return;}
    setPhase("prepare");
    motionFrame.current=requestAnimationFrame(()=>{motionFrame.current=requestAnimationFrame(()=>{
      setPhase("opening");morphTimer.current=setTimeout(()=>setPhase("open"),455);
    })});
  };
  const close=()=>{
    if(phase==="closed"||phase==="closing")return;
    if(morphTimer.current)clearTimeout(morphTimer.current);cancelAnimationFrame(motionFrame.current);
    const finish=()=>{motionLock.current=false;closeScroll.current=anchor?.previousScroll??0;setPhase("closed");requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));};
    if(phase==="prepare"||matchMedia("(prefers-reduced-motion: reduce)").matches){finish();return;}
    setPhase("closing");morphTimer.current=setTimeout(finish,455);
  };
  useEffect(()=>()=>{if(morphTimer.current)clearTimeout(morphTimer.current);cancelAnimationFrame(motionFrame.current)},[]);
  const openProduct=(p:GBEntry)=>{productTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;productScroll.current=hero.current?.querySelector("[data-catalog-scroll]")?.scrollTop??0;setSelected(p);window.scrollTo({top:0,behavior:"instant"});};
  const closeProduct=()=>{setSelected(null);requestAnimationFrame(()=>{const scroller=hero.current?.querySelector("[data-catalog-scroll]");if(scroller)scroller.scrollTop=productScroll.current;productTrigger.current?.focus({preventScroll:true});if(scroller)scroller.scrollTop=productScroll.current;});};
  useEffect(()=>{if(!open&&!selected)return;const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){if(selected)closeProduct();else close()}};window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key)},[open,selected,phase,anchor]);
  const openEvent=(event:GBEvent,trigger:HTMLElement)=>{
    if(!hero.current)return;
    eventTrigger.current=trigger;
    const screen=hero.current.closest("[data-gb-home]")?.getBoundingClientRect();
    if(screen)setChatOrigin(Math.round(hero.current.getBoundingClientRect().bottom-screen.top+15));
    setChatEvent(event);window.scrollTo({top:0,behavior:"instant"});
  };
  const closeEvent=()=>{setChatEvent(null);requestAnimationFrame(()=>eventTrigger.current?.focus({preventScroll:true}));};
  const showCommunities=communities.filter(c=>!query||c.name.toLowerCase().includes(query.toLowerCase()));
  return <main className={styles.screen} data-gb-home data-catalog-open={open} data-catalog-morph={morph} data-catalog-phase={phase} data-product-open={Boolean(selected)} data-event-chat-open={Boolean(chatEvent)} style={chatEvent?{"--chat-origin":chatOrigin+"px"} as CSSProperties:anchor?{"--grid-counter":anchor.gridOffset+"px","--grid-start":anchor.gridShift+"px","--logo-shift":anchor.logoShift+"px","--dock-shift":anchor.dockShift+"px","--layout-shift":anchor.offset+"px"} as CSSProperties:undefined}>
    <div className={styles.backdrop} aria-hidden="true">
      <Picture file="wallpaper-original.png" className={styles.wallpaper}/>
      <Picture file="wallpaper-frost.webp" className={styles.wallpaperBlur}/>

    </div>
    <div ref={logo} className={styles.wordmark} aria-label="Garment Buro">GARMENT&nbsp;&nbsp; BURO</div>
    <div className={styles.content} aria-hidden={Boolean(selected||chatEvent)} inert={Boolean(selected||chatEvent)}>
      <label className={styles.search}><Search size={16} aria-hidden="true"/><input value={query} onChange={e=>setQuery(e.target.value)} type="search" placeholder="Найти вещь, автора или сообщество" aria-label="Поиск"/></label>
      <section ref={hero} className={styles.catalog} data-gb-catalog aria-label="Каталог" style={anchor?{"--morph-offset":anchor.offset+"px","--morph-height":anchor.height+"px"} as CSSProperties:undefined}
        onTouchStart={e=>{if(!open)touch.current={x:e.touches[0].clientX,y:e.touches[0].clientY}}}
        onTouchEnd={e=>{const t=touch.current;touch.current=null;if(!t)return;const x=e.changedTouches[0].clientX-t.x,y=e.changedTouches[0].clientY-t.y;if(!open&&Math.max(Math.abs(x),Math.abs(y))>42){suppressClick.current=Date.now()+450;advance((Math.abs(x)>Math.abs(y)?x:y)<0?1:-1);}}}>
        <div ref={previewShape} className={styles.catalogClosed} data-squircle-visual aria-hidden={open} inert={open}>
        <Picture file="campaign-underlay.png" className={styles.catalogUnderlay}/>
        {campaigns.map((c,i)=><img key={c.file} ref={i===slide?heroImage:undefined} data-cover={i===2} data-active={i===slide} src={asset(c.file)} alt="" className={styles.campaign} style={{height:c.height,top:c.top,objectFit:i===2?"cover":"fill"}} onLoad={i===slide?paintContinuation:undefined} draggable={false}/>)}
        <CardHeader title="Каталог"/>
        <div className={styles.pagination} aria-label="Фотографии каталога">
          {campaigns.map((_,i)=><button type="button" aria-label={"Фото "+(i+1)} aria-pressed={i===slide} key={i} onClick={()=>setSlide(i)}><Picture file={i===slide?"dot-active.svg":"dot.svg"}/></button>)}
          {Array.from({length:5},(_,i)=><span key={i}><Picture file="dot.svg"/></span>)}
        </div>
        <button type="button" className={styles.product} aria-label="Открыть изделие Horse Community" onClick={e=>{e.stopPropagation();if(Date.now()>suppressClick.current)openProduct(figmaSample);}}>
          <Picture file="lens.svg" className={styles.lens}/>
          <div className={styles.productSurface}/>
          <div className={styles.productImage}><Picture file="product.png"/></div>
          <div className={styles.productName}>Майка Horse Community</div>
        </button>
        <svg className={styles.squircleRim} data-squircle-rim aria-hidden="true"><path fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.25"/></svg>
        <button ref={trigger} type="button" className={styles.catalogOpenTrigger} aria-label="Открыть каталог" aria-expanded={open} onClick={()=>{if(Date.now()>suppressClick.current)openCatalog()}}/>
        </div>
        <GarmentBuroCatalog query={query} onClose={close} open={open} morph={morph} phase={phase} onProduct={openProduct} anchor={anchor}/>
      </section>
      <div className={styles.grid} aria-hidden={open} inert={open} data-bento-active={bentoPage}>
        <div className={styles.bentoStage} ref={lowerScroll} data-bento-scroll data-bento-dragging="false" data-events-expanded={eventsExpanded}
          onPointerDown={bentoPointerDown} onPointerMove={bentoPointerMove} onPointerUp={e=>bentoPointerEnd(e)} onPointerCancel={e=>bentoPointerEnd(e,true)}
          onClickCapture={e=>{if(Date.now()<lowerSuppressClick.current){e.preventDefault();e.stopPropagation();}}} role="region" aria-label="Листайте разделы" tabIndex={0}
          onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();switchBento(e.key==="ArrowRight"?1:0);}}}>
        <div className={styles.bentoTop} data-bento-page="0">
        <section className={styles.communities} aria-label="Сообщества">
          <Picture file="horse.png" className={styles.communityBackground}/>
          <div className={styles.communityTone}/>
          <canvas ref={left} className={styles.continuation} data-edge="left" aria-hidden="true"/>
          <CardHeader title="Сообщества"/>
          <div className={styles.rows}>
            {showCommunities.map((c,i)=><div className={styles.row} key={i}><Picture file={c.image}/><div className={styles.rowText}><strong>{c.name}</strong><span>Сообщество</span></div></div>)}
            {!showCommunities.length&&<p className={styles.emptySearch}>Ничего не найдено</p>}
          </div>
        </section>
        <section className={styles.people} aria-label="Люди">
          <Picture file="avatar-liza.png" className={styles.peopleBackground}/>
          <div className={styles.peopleTone}/>
          <canvas ref={right} className={styles.continuation} data-edge="right" aria-hidden="true"/>
          <CardHeader title="Люди"/>
          <div className={styles.avatars}>
            <Picture file={avatars[0]} className={styles.avatarOne}/>
            <Picture file={avatars[2]} className={styles.avatarThree}/>
            <Picture file={avatars[1]} className={styles.avatarTwo}/>
          </div>
          <div className={styles.personName}>Liza Kukharskaia</div>
        </section>
        <Link href={constructor} className={styles.create} data-gb-create aria-hidden={bentoPage===1} tabIndex={bentoPage===1?-1:undefined}><Picture file="add.svg"/><span>Создай образ</span></Link>
        </div>
        <section className={styles.eventArrival} data-bento-page="1" data-events-expanded={eventsExpanded} inert={bentoPage!==1} aria-hidden={bentoPage!==1} aria-label="События сообществ, демонстрационный календарь">
          <div className={styles.eventsTile}>
            <canvas ref={eventsEdge} className={styles.continuation} data-edge="events" aria-hidden="true"/>
            <div className={styles.eventsContent}>
              <button type="button" className={styles.eventsHeading} aria-expanded={eventsExpanded} aria-label={eventsExpanded?"Свернуть события":"Развернуть события"} onClick={()=>setEventsExpanded(v=>!v)}><h2>События <span>ноябрь</span></h2><span className={styles.eventsDemo}>Пример {eventsExpanded?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</span></button>
              <div className={styles.eventWeek} role="group" aria-label="Выбрать день">
                {eventDays.map((name,i)=>{const date=8+i;return <button key={date} type="button" aria-label={date+" ноября"} aria-pressed={eventDay===date} onClick={()=>setEventDay(date)}><small>{name}</small><strong>{date}</strong><span className={styles.eventDots}>{date===11&&<><i/><i/></>}</span></button>})}
              </div>
              <div className={styles.eventDateLabel}>{eventDay===11?"Среда, 11 ноября · 2 события":eventDay+" ноября · Нет событий"}</div>
              <div className={styles.eventList}>
                {eventDay===11?figmaEvents.map((event,index)=><button type="button" key={event.id} className={styles.eventRow} data-secondary={index>0} onClick={e=>openEvent(event,e.currentTarget)}><Picture file={event.image}/><div><strong>{event.name}</strong><span>{event.place}</span></div><b>{event.time}</b></button>):<div className={styles.noEvents}>На этот день пока ничего нет</div>}
              </div>
            </div>
          </div>
        </section>
        </div>
        <div className={styles.bentoPagination} role="group" aria-label="Страницы нижних блоков">
          {[0,1].map(page=><button type="button" key={page} aria-label={page===0?"Сообщества и люди":"События"} aria-pressed={bentoPage===page} onClick={()=>switchBento(page)}><span/></button>)}
        </div>
      </div>
    </div>
    {chatEvent&&<GarmentBuroEventChat key={chatEvent.id} event={chatEvent} onClose={closeEvent}/>}
    {selected&&<GarmentBuroProduct key={selected.slug} product={selected} onBack={closeProduct}/>}
    <div className={styles.dock} aria-label="Garment Buro">
      <div className={styles.dockHandle}/>
      <Picture file="dock.svg" className={styles.dockShape}/>
      <Picture file="logo.png" className={styles.dockLogo}/>
      <span className={styles.dockBrand}>Garment Buro</span>
      <span className={styles.dockLogin}>Войти в ЛК</span>
      <span className={styles.dockCart}>Корзина (0)</span>
    </div>
  </main>;
}
