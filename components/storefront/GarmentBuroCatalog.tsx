"use client";

import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,ArrowDownUp,Heart,LayoutGrid,List,Plus,Check,Share2,BookmarkPlus,MessageCircle,UsersRound,Shirt,Ellipsis} from "lucide-react";
import {catalog} from "@/lib/catalog";
import {formatMoney} from "@/lib/utils";
import styles from "./GarmentBuroHome.module.css";
import {gbSquirclePath,gbSquircleSideInset,gbCorner} from "@/lib/gb-squircle";

const emojiReactions=[{emoji:"🔥",label:"Реакция огонь"},{emoji:"❤️",label:"Лайк"},{emoji:"😍",label:"Влюблён"},{emoji:"👀",label:"Интересно"},{emoji:"🤯",label:"Вау"}];
const photos=["campaign-snow.webp","campaign-dark.webp","campaign-blue.webp","campaign-underlay.webp","horse.webp","campaign-snow.webp"];
export type GBEntry=(typeof catalog)[number]&{editorial:string;preview:string;isFigma?:boolean};
// Exact Figma sample is only visible on the isolated Garment Buro design preview.
export const figmaSample:GBEntry={...catalog[0],slug:"figma-horse-community",name:"Майка Horse Community",description:"Авторский принт Horse Community",price:4300,image:"/gb-home/product.webp",preview:"/gb-home/product.webp",editorial:"/gb-home/campaign-snow.webp",isFigma:true};
const items:GBEntry[]=[figmaSample,...catalog.map((p,i)=>({...p,editorial:"/gb-home/"+photos[(i+1)%photos.length],preview:p.slug==="atelier-collaba"?"/storefront/product/atelier-source.webp":"/storefront/catalog/"+p.slug+"-400.webp"}))];
type Entry=GBEntry;
export type CatalogAnchor={file:string;imageHeight:string;imageTop:string;cover:boolean;height:number;top:number;offset:number;gridOffset:number;gridShift:number;logoShift:number;previousScroll:number;dockShift:number};

// A single flexible glass membrane. Only the seams between cards change shape.
type CardRect={top:number;bottom:number;left:number;right:number};
type Seam={y:number;prev?:CardRect;next?:CardRect;flap?:{top:number;bottom:number;left:number;right:number;fullHeight:number;nextTop:number;nextLeft:number;nextRight:number;nextHeight:number}};
function glassOutline(width:number,height:number,seams:Seam[],depth:number) {
  const x=.65,y=.65,w=width-.65,h=height-.65,r=Math.min(23,width/3,height/3),spread=19;
  const n=(v:number)=>Math.round(v*10)/10;
  let d=`M ${n(x+r)} ${y} H ${n(w-r)} Q ${w} ${y} ${w} ${n(y+r)}`;
  for(const joint of seams) {
    const seam=joint.y,flap=joint.flap;
    if(flap){
      const fw=flap.right-flap.left,fh=flap.bottom-flap.top,f=flap.top,b=flap.bottom,t=depth/14;
      const right=(val:number)=>n(w+(Math.min(w,val+.8)-w)*t);
      const side=(localY:number)=>flap.right-gbSquircleSideInset(fw,flap.fullHeight,flap.fullHeight-fh+localY);
      d+=` V ${n(f-14)} C ${w} ${n(f-7)} ${right(side(0))} ${n(f-3)} ${right(side(0))} ${n(f)}`;
      for(let j=1;j<=32;j++){const v=fh*j/32;d+=` L ${right(side(v))} ${n(f+v)}`;}
      const nw=flap.nextRight-flap.nextLeft,p=gbCorner(nw,flap.nextHeight).p;
      d+=` L ${right(flap.nextRight-gbSquircleSideInset(nw,flap.nextHeight,0))} ${n(flap.nextTop)}`;
      const end=Math.min(p,Math.max(1,h-r-flap.nextTop));
      for(let j=1;j<=24;j++){const v=end*j/24;d+=` L ${right(flap.nextRight-gbSquircleSideInset(nw,flap.nextHeight,v))} ${n(flap.nextTop+v)}`;}
      continue;
    }
    if(joint.prev&&joint.next){
      const prev=joint.prev,next=joint.next,pc=gbCorner(prev.right-prev.left,prev.bottom-prev.top),nc=gbCorner(next.right-next.left,next.bottom-next.top),t=depth/14;
      if(prev.bottom-pc.p>r&&next.top+nc.p<h-r){
        const pr=(inset:number)=>n(w+(Math.min(w,prev.right-inset+.8)-w)*t);
        const nr=(inset:number)=>n(w+(Math.min(w,next.right-inset+.8)-w)*t);
        const a=prev.bottom-pc.p,b=next.top;
        d+=` V ${n(a)} C ${pr(0)} ${n(a+pc.a)} ${pr(0)} ${n(a+pc.a+pc.b)} ${pr(pc.c)} ${n(prev.bottom-pc.c)} C ${pr(2*pc.c)} ${n(prev.bottom)} ${pr(pc.b+2*pc.c)} ${n(prev.bottom)} ${pr(pc.p)} ${n(prev.bottom)} L ${nr(nc.p)} ${n(b)} C ${nr(nc.p-nc.a)} ${n(b)} ${nr(nc.p-nc.a-nc.b)} ${n(b)} ${nr(nc.c)} ${n(b+nc.c)} C ${nr(0)} ${n(b+2*nc.c)} ${nr(0)} ${n(b+nc.b+2*nc.c)} ${nr(0)} ${n(b+nc.p)}`;
        continue;
      }
    }
    d+=` V ${n(seam-spread)} C ${w} ${n(seam-8)} ${n(w-depth)} ${n(seam-7)} ${n(w-depth)} ${n(seam)} C ${n(w-depth)} ${n(seam+7)} ${w} ${n(seam+8)} ${w} ${n(seam+spread)}`;
  }
  d+=` V ${n(h-r)} Q ${w} ${h} ${n(w-r)} ${h} H ${n(x+r)} Q ${x} ${h} ${x} ${n(h-r)}`;
  for(const joint of [...seams].reverse()) {
    const seam=joint.y,flap=joint.flap;
    if(flap){
      const fw=flap.right-flap.left,fh=flap.bottom-flap.top,f=flap.top,t=depth/14;
      const left=(val:number)=>n(x+(Math.max(x,val-.8)-x)*t);
      const side=(localY:number)=>flap.left+gbSquircleSideInset(fw,flap.fullHeight,flap.fullHeight-fh+localY);
      const nw=flap.nextRight-flap.nextLeft,p=gbCorner(nw,flap.nextHeight).p,end=Math.min(p,Math.max(1,h-r-flap.nextTop));
      d+=` V ${n(flap.nextTop+end)}`;
      for(let j=24;j>=0;j--){const v=end*j/24;d+=` L ${left(flap.nextLeft+gbSquircleSideInset(nw,flap.nextHeight,v))} ${n(flap.nextTop+v)}`;}
      for(let j=32;j>=0;j--){const v=fh*j/32;d+=` L ${left(side(v))} ${n(f+v)}`;}
      d+=` C ${left(side(0))} ${n(f-3)} ${x} ${n(f-7)} ${x} ${n(f-14)}`;
      continue;
    }
    if(joint.prev&&joint.next){
      const prev=joint.prev,next=joint.next,pc=gbCorner(prev.right-prev.left,prev.bottom-prev.top),nc=gbCorner(next.right-next.left,next.bottom-next.top),t=depth/14;
      if(prev.bottom-pc.p>r&&next.top+nc.p<h-r){
        const pl=(inset:number)=>n(x+(Math.max(x,prev.left+inset-.8)-x)*t);
        const nl=(inset:number)=>n(x+(Math.max(x,next.left+inset-.8)-x)*t);
        const a=prev.bottom-pc.p,b=next.top;
        d+=` V ${n(b+nc.p)} C ${nl(0)} ${n(b+nc.b+2*nc.c)} ${nl(0)} ${n(b+2*nc.c)} ${nl(nc.c)} ${n(b+nc.c)} C ${nl(nc.p-nc.a-nc.b)} ${n(b)} ${nl(nc.p-nc.a)} ${n(b)} ${nl(nc.p)} ${n(b)} L ${pl(pc.p)} ${n(prev.bottom)} C ${pl(pc.b+2*pc.c)} ${n(prev.bottom)} ${pl(2*pc.c)} ${n(prev.bottom)} ${pl(pc.c)} ${n(prev.bottom-pc.c)} C ${pl(0)} ${n(a+pc.a+pc.b)} ${pl(0)} ${n(a+pc.a)} ${pl(0)} ${n(a)}`;
        continue;
      }
    }
    d+=` V ${n(seam+spread)} C ${x} ${n(seam+8)} ${n(x+depth)} ${n(seam+7)} ${n(x+depth)} ${n(seam)} C ${n(x+depth)} ${n(seam-7)} ${x} ${n(seam-8)} ${x} ${n(seam-spread)}`;
  }
  return d+` V ${n(y+r)} Q ${x} ${y} ${n(x+r)} ${y} Z`;
}

export function GarmentBuroCatalog({query,onClose,open,morph,phase,onProduct,anchor}:{query:string;onClose:()=>void;open:boolean;morph:boolean;phase:string;onProduct:(p:GBEntry)=>void;anchor:CatalogAnchor|null}){
  const [mode,setMode]=useState<"feed"|"grid">("feed");
  const [toolbarExpanded,setToolbarExpanded]=useState(false);
  const [fav,setFav]=useState<Set<string>>(()=>new Set());
  const [saved,setSaved]=useState<Set<string>>(()=>new Set());
  const [favoriteOnly,setFavoriteOnly]=useState(false);
  const [sort,setSort]=useState<0|1|2>(0);
  const [active,setActive]=useState<string|null>(null);
  const [activeFeed,setActiveFeed]=useState<string|null>(null);
  const [reactions,setReactions]=useState<Record<string,string>>({});
  const [prefsReady,setPrefsReady]=useState(false);
  const [socialPanel,setSocialPanel]=useState<"discussion"|"community"|"looks"|"more"|null>(null);
  const [comments,setComments]=useState<Record<string,string[]>>({});
  const [draft,setDraft]=useState("");
  useEffect(()=>{
    try {
      const data=JSON.parse(localStorage.getItem("gb-demo-style-v1")||"{}");
      if(Array.isArray(data.style))setFav(new Set(data.style.filter((x:unknown)=>typeof x==="string")));
      if(data.reactions&&typeof data.reactions==="object")setReactions(data.reactions);
    } catch {}
    setPrefsReady(true);
  },[]);
  useEffect(()=>{if(prefsReady)try{localStorage.setItem("gb-demo-style-v1",JSON.stringify({style:[...fav],reactions}));}catch{}},[fav,reactions,prefsReady]);
  const [toast,setToast]=useState("");
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const back=useRef<HTMLButtonElement>(null);
  const anchorRow=useRef<HTMLElement>(null);
  const userScrolling=useRef(false);
  const markPanelLayout=useRef<(()=>void)|null>(null);
  const membrane=useRef<SVGSVGElement>(null),membranePath=useRef<SVGPathElement>(null),membraneTween=useRef<SVGAnimateElement>(null);
  const shapeRows=()=>{
    const el=scroll.current;if(!el)return;
    for(const row of el.querySelectorAll<HTMLElement>("[data-feed-product]")){
      const visual=row.querySelector<HTMLElement>("[data-squircle-visual]");
      const surface=row.querySelector<HTMLElement>("."+styles.socialSurface);
      if(!visual)continue;
      const w=visual.clientWidth,h=visual.clientHeight;
      if(w<2||h<2)continue;
      const key=w+":"+h;
      if(visual.dataset.shapeKey!==key){
        const path=gbSquirclePath(w,h);
        visual.style.clipPath=`path("${path}")`;visual.dataset.shapeKey=key;
        const svg=visual.querySelector<SVGSVGElement>("[data-squircle-rim]");
        svg?.setAttribute("viewBox",`0 0 ${w} ${h}`);svg?.querySelector("path")?.setAttribute("d",path);
      }
      if(surface&&surface.clientHeight>0){
        const sw=surface.clientWidth,sh=surface.clientHeight,inset=9,fullHeight=Math.max(h,sh+76);
        const flapKey=sw+":"+sh+":"+fullHeight;
        if(surface.dataset.shapeKey!==flapKey){
          const path=gbSquirclePath(sw-inset*2,fullHeight,38,inset,sh-fullHeight);
          surface.style.clipPath=`path("${path}")`;surface.dataset.shapeKey=flapKey;surface.dataset.fullHeight=String(fullHeight);
          const outline=surface.querySelector<SVGSVGElement>("."+styles.socialOutline);
          outline?.setAttribute("viewBox",`0 0 ${sw} ${sh}`);outline?.querySelector("path")?.setAttribute("d",path);
        }
      }
    }
  };
  const filteredStyle=favoriteOnly?fav:null;
  useEffect(()=>{
    const el=scroll.current;
    if(!el||!open||morph)return;
    const shell=el.closest<HTMLElement>("[data-gb-catalog]");
    if(!morph)userScrolling.current=false;
    let idle:ReturnType<typeof setTimeout>|undefined;
    let depth=0,width=0,height=0,seams:Seam[]=[];
    let motionTimer:ReturnType<typeof setTimeout>|undefined;
    let motion:{start:number;from:number;target:number;duration:number}|null=null;
    const currentDepth=()=>{
      if(!motion)return depth;
      const t=Math.max(0,Math.min(1,(performance.now()-motion.start)/motion.duration));
      const ease=motion.target===0?t*t*(3-2*t):1-Math.pow(1-t,3);
      return motion.from+(motion.target-motion.from)*ease;
    };
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
    const measure=()=>{
      shapeRows();
      const svg=membrane.current;if(!svg)return;
      const b=svg.getBoundingClientRect();
      width=b.width;height=b.height;
      if(width<2||height<2)return;
      svg.setAttribute("viewBox",`0 0 ${width} ${height}`);
      const rows=Array.from(el.querySelectorAll<HTMLElement>("[data-feed-product]"));
      const nextSeams:Seam[]=[];
      const rects=rows.map(row=>row.getBoundingClientRect());
      const visuals=rows.map(row=>row.querySelector<HTMLElement>("[data-squircle-visual]")?.getBoundingClientRect()??row.getBoundingClientRect());
      const local=(r:DOMRect)=>({top:r.top-b.top,bottom:r.bottom-b.top,left:r.left-b.left,right:r.right-b.left});
      for(let i=0;i<rows.length-1;i++){
        const bottom=rects[i].bottom,top=rects[i+1].top;
        const seam=(bottom+top)/2-b.top;
        if(seam>50&&seam<height-44){
          const flap=rows[i].querySelector<HTMLElement>("."+styles.socialSurface);
          const fr=flap?.getBoundingClientRect(),rr=flap?.closest("[data-feed-social]")?.getBoundingClientRect();
          const visible=fr&&rr?Math.max(0,Math.min(fr.bottom,rr.bottom)-Math.max(fr.top,rr.top)):0;
          nextSeams.push({y:seam,prev:local(visuals[i]),next:local(visuals[i+1]),flap:fr&&flap?.dataset.fullHeight&&visible>1&&fr.top-b.top>38?{top:fr.top-b.top,bottom:Math.min(fr.bottom,rr!.bottom)-b.top,left:fr.left-b.left+9,right:fr.right-b.left-9,fullHeight:Number(flap.dataset.fullHeight),nextTop:rects[i+1].top-b.top,nextLeft:rects[i+1].left-b.left,nextRight:rects[i+1].right-b.left,nextHeight:rects[i+1].height}:undefined});
        }
      }
      seams=nextSeams;
    };
    const stopMotion=()=>{
      if(motionTimer)clearTimeout(motionTimer);
      if(motion){
        depth=currentDepth();motion=null;
        try{membraneTween.current?.endElement()}catch{}
      }
    };
    const draw=(value:number)=>{
      if(width<2||height<2)return;
      stopMotion();depth=value;
      membranePath.current?.setAttribute("d",glassOutline(width,height,seams,depth));
      if(membrane.current){membrane.current.dataset.depth=String(Math.round(depth*10)/10);membrane.current.dataset.seams=String(seams.length);membrane.current.dataset.flapJoints=String(seams.filter(s=>s.flap).length);membrane.current.dataset.bending="false";}
    };
    // Two compatible SVG paths and the browser's own interpolation. No React,
    // DOM measurement or JS attribute mutation on animation frames.
    const bend=(target:number,refresh=false)=>{
      stopMotion();
      if(refresh)measure();
      if(reduced||Math.abs(depth-target)<.05){draw(target);return;}
      const path=membranePath.current,tween=membraneTween.current;
      if(!path||!tween||typeof tween.beginElement!=="function"){draw(target);return;}
      const duration=target===0?260:420,from=depth;
      const fromPath=glassOutline(width,height,seams,from),toPath=glassOutline(width,height,seams,target);
      path.setAttribute("d",toPath);
      tween.setAttribute("from",fromPath);tween.setAttribute("to",toPath);
      tween.setAttribute("dur",duration+"ms");tween.setAttribute("keySplines",target===0?".35 0 .65 1":".33 1 .68 1");
      motion={start:performance.now(),from,target,duration};
      try{tween.beginElement()}catch{draw(target);return;}
      if(membrane.current){membrane.current.dataset.depth=String(target);membrane.current.dataset.seams=String(seams.length);membrane.current.dataset.flapJoints=String(seams.filter(s=>s.flap).length);membrane.current.dataset.bending="true";}
      motionTimer=setTimeout(()=>{motion=null;depth=target;if(membrane.current)membrane.current.dataset.bending="false";},duration+20);
    };
    const restingDepth=mode==="feed"&&!reduced?14:0;
    const initial=()=>{
      if(morph)return;
      measure();draw(restingDepth);
    };
    const resize=new ResizeObserver(()=>{if(!morph){measure();draw(el.dataset.flow==="moving"?0:restingDepth);}});
    if(membrane.current)resize.observe(membrane.current);
    const initialFrame=requestAnimationFrame(initial);

    let touchOrigin:number|null=null, fingerMoving=false,releasedAt=0,lastTop=el.scrollTop,lastTime=performance.now(),velocity=0;
    let layoutActive=false,layoutTimer:ReturnType<typeof setTimeout>|undefined,lastWheel=0;
    const finishLayout=()=>{layoutActive=false;measure();draw(restingDepth);};
    const reshape=()=>{
      if(fingerMoving||el.dataset.flow==="moving"&&!layoutActive)return;
      if(idle)clearTimeout(idle);
      if(layoutTimer)clearTimeout(layoutTimer);
      layoutActive=true;releasedAt=0;
      el.dataset.flow="rest";if(shell)shell.dataset.shellFlow="rest";
      measure();draw(restingDepth);
      layoutTimer=setTimeout(finishLayout,90);
    };
    markPanelLayout.current=()=>{
      layoutActive=true;releasedAt=0;reshape();
    };
    const stopLayout=()=>{layoutActive=false;if(layoutTimer)clearTimeout(layoutTimer);};
    const wheelInput=()=>{lastWheel=performance.now();stopLayout();intentional();};
    const intentional=()=>{userScrolling.current=true;};
    const settle=()=>{
      if(layoutActive||fingerMoving||el.dataset.flow==="rest")return;
      if(idle)clearTimeout(idle);
      // The seam coordinates change during scrolling. First reach a straight
      // outline; then update the joints at zero depth, never teleport a dent.
      const remaining=motion?.target===0?motion.duration-(performance.now()-motion.start):0;
      if(remaining>1){idle=setTimeout(settle,remaining+4);return;}
      stopMotion();draw(0);el.dataset.flow="rest";if(shell)shell.dataset.shellFlow="rest";bend(restingDepth,true);
    };
    const moved=()=>{
      if(layoutActive||morph&&!userScrolling.current)return;
      if(el.dataset.flow!=="moving"){el.dataset.flow="moving";if(shell)shell.dataset.shellFlow="moving";if(!morph)bend(0);}
      if(idle)clearTimeout(idle);
      if(!fingerMoving)idle=setTimeout(settle,135);
    };
    const scrollMotion=()=>{
      const now=performance.now(),top=el.scrollTop,dt=now-lastTime;
      if(dt>0){const speed=Math.abs(top-lastTop)/Math.max(8,dt);velocity=velocity*.35+speed*.65;}
      lastTop=top;lastTime=now;
      if(layoutActive&&!fingerMoving&&now-lastWheel>150)return;
      // Preserve direct manipulation and native momentum. Shorten only its slow tail once.
      if(releasedAt&&!fingerMoving&&now-releasedAt>320&&velocity<.105){
        releasedAt=0;el.scrollTo({top,behavior:"instant"});
      }
      moved();
    };
    const touchStart=(event:TouchEvent)=>{intentional();releasedAt=0;lastTop=el.scrollTop;lastTime=performance.now();velocity=0;touchOrigin=event.touches[0]?.clientY??null;fingerMoving=false;};
    const touchMove=(event:TouchEvent)=>{
      if(touchOrigin===null||event.touches.length!==1)return;
      if(Math.abs(event.touches[0].clientY-touchOrigin)>6){stopLayout();fingerMoving=true;moved();}
    };
    const touchEnd=()=>{touchOrigin=null;if(fingerMoving){fingerMoving=false;releasedAt=performance.now();moved();}};

    let layoutInitialized=false;
    const layoutObserver=new ResizeObserver(()=>{if(!layoutInitialized){layoutInitialized=true;return;}if(!morph)reshape();});
    if(el.firstElementChild)layoutObserver.observe(el.firstElementChild);
    el.addEventListener("scroll",scrollMotion,{passive:true});
    el.addEventListener("scrollend",settle,{passive:true});
    el.addEventListener("pointerdown",intentional,{passive:true});
    el.addEventListener("touchstart",touchStart,{passive:true});
    el.addEventListener("touchmove",touchMove,{passive:true});
    el.addEventListener("touchend",touchEnd,{passive:true});
    el.addEventListener("touchcancel",touchEnd,{passive:true});
    el.addEventListener("wheel",wheelInput,{passive:true});
    return ()=>{
      el.removeEventListener("scroll",scrollMotion);
      el.removeEventListener("scrollend",settle);
      el.removeEventListener("pointerdown",intentional);
      el.removeEventListener("touchstart",touchStart);
      el.removeEventListener("touchmove",touchMove);
      el.removeEventListener("touchend",touchEnd);
      el.removeEventListener("touchcancel",touchEnd);
      el.removeEventListener("wheel",wheelInput);markPanelLayout.current=null;if(layoutTimer)clearTimeout(layoutTimer);
      if(idle)clearTimeout(idle);stopMotion();cancelAnimationFrame(initialFrame);resize.disconnect();layoutObserver.disconnect();el.dataset.flow="rest";if(shell)shell.dataset.shellFlow="rest";
    };
  },[open,mode,morph,query,sort,favoriteOnly,filteredStyle]);
  useEffect(()=>{if(!open){setMode("feed");setToolbarExpanded(false);}else{userScrolling.current=false;setToolbarExpanded(false);back.current?.focus({preventScroll:true});}},[open]);
  useLayoutEffect(()=>{scroll.current?.scrollTo({top:0});},[mode,query,sort,favoriteOnly]);
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current)},[]);
  const list=useMemo(()=>{
    const q=query.trim().toLowerCase();
    const filtered=items.filter(p=>(!q||(p.name+" "+p.description).toLowerCase().includes(q))&&(!favoriteOnly||fav.has(p.slug)));
    return sort===0?filtered:[...filtered].sort((a,b)=>(a.price-b.price)*(sort===1?1:-1));
  },[query,sort,favoriteOnly,fav]);
  // Keep the source photograph at its original screen Y while the sheet and
  // search row resize. A preceding feed item occupies the space revealed above it.
  const anchored=Boolean(anchor&&mode==="feed"&&sort===0&&!favoriteOnly&&!query.trim()&&list.length>1);
  const feedList=anchored?[list[list.length-1],...list.slice(0,-1)]:list;
  useLayoutEffect(()=>{shapeRows();},[open,phase,mode,query,sort,favoriteOnly]);
  useLayoutEffect(()=>{
    if(phase!=="prepare"||!anchor||!anchored)return;
    const row=anchorRow.current,container=scroll.current;
    if(row&&container){
      const delta=row.getBoundingClientRect().top-anchor.top;
      if(Math.abs(delta)>.5)container.scrollTop+=delta;
    }
  },[phase,anchor,anchored]);
  useLayoutEffect(()=>{
    const rail=scroll.current?.querySelector<HTMLElement>("[data-feed-social][data-open=true]");
    const content=rail?.querySelector<HTMLElement>("."+styles.socialContent);
    if(rail&&content)rail.style.setProperty("--flap-height",content.getBoundingClientRect().height+"px");
  },[activeFeed,socialPanel,comments]);
  function notify(message:string){setToast(message);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(""),1800);}
  function toggleFav(p:Entry){setFav(before=>{const next=new Set(before);if(next.has(p.slug))next.delete(p.slug);else next.add(p.slug);return next;});}
  function toggleSave(p:Entry){const has=saved.has(p.slug);setSaved(before=>{const next=new Set(before);if(has)next.delete(p.slug);else next.add(p.slug);return next;});notify(has?"Убрано из подборки":"Добавлено в подборку");}
  async function share(p:Entry){
    const text=p.name+" · "+formatMoney(p.price);
    try{if(navigator.share){await navigator.share({title:p.name,text});return;}if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text);notify("Название и цена скопированы");return;}}catch(e){if(e instanceof Error&&e.name==="AbortError")return;}
    notify(text);
  }
  // Read the underlying displayed editorial image, not its overlay or the garment.
  // Map the centre / 10px-above-bottom point through the real cover/fill crop.
  function samplePanelTint(slug:string){
    const row=Array.from(scroll.current?.querySelectorAll<HTMLElement>("[data-feed-product]")??[]).find(el=>el.dataset.feedProduct===slug);
    const visual=row?.querySelector<HTMLElement>("."+styles.feedVisual+",."+styles.anchorVisual);
    const img=visual?.querySelector<HTMLImageElement>("img."+styles.editorial+",img."+styles.anchorImage);
    if(!row||!visual||!img||!img.complete||!img.naturalWidth)return;
    const box=visual.getBoundingClientRect(),r=img.getBoundingClientRect();
    if(r.width<1||r.height<1)return;
    let left=r.left,top=r.top,w=r.width,h=r.height;
    if(getComputedStyle(img).objectFit==="cover"){
      const scale=Math.max(r.width/img.naturalWidth,r.height/img.naturalHeight);
      w=img.naturalWidth*scale;h=img.naturalHeight*scale;
      left+=(r.width-w)/2;top+=(r.height-h)/2;
    }
    const sx=Math.max(0,Math.min(img.naturalWidth-1,Math.floor((box.left+box.width/2-left)*img.naturalWidth/w)));
    const sy=Math.max(0,Math.min(img.naturalHeight-1,Math.floor((box.bottom-10-top)*img.naturalHeight/h)));
    try {
      const canvas=document.createElement("canvas");canvas.width=1;canvas.height=1;
      const ctx=canvas.getContext("2d",{willReadFrequently:true});if(!ctx)return;
      ctx.drawImage(img,sx,sy,1,1,0,0,1,1);
      const [red,green,blue]=ctx.getImageData(0,0,1,1).data;
      const tint=`${red} ${green} ${blue}`;
      row.style.setProperty("--flap-tint",tint);row.dataset.flapTint=tint;row.dataset.tintSample=`${sx},${sy}`;
    }catch{}
  }
  function toggleActiveFeed(p:Entry){
    samplePanelTint(p.slug);markPanelLayout.current?.();setActiveFeed(a=>a===p.slug?null:p.slug);setSocialPanel(null);setDraft("");
  }
  function toggleReaction(p:Entry,emoji:string){
    setReactions(before=>{
      const next={...before};
      if(next[p.slug]===emoji)delete next[p.slug];else next[p.slug]=emoji;
      return next;
    });
  }
  function feedActions(p:Entry){
    return <div className={styles.feedQuickOverlay} data-feed-quick={p.slug} aria-label="Реакции">
      {emojiReactions.map(r=><button type="button" key={r.emoji} aria-label={r.label} aria-pressed={reactions[p.slug]===r.emoji} onClick={()=>toggleReaction(p,r.emoji)}><span>{r.emoji}</span>{reactions[p.slug]===r.emoji&&<small>1</small>}</button>)}
    </div>;
  }
  function socialActions(p:Entry){
    const show=activeFeed===p.slug,liked=fav.has(p.slug);
    const select=(panel:typeof socialPanel)=>{markPanelLayout.current?.();setSocialPanel(value=>value===panel?null:panel);setDraft("");};
    const messages=comments[p.slug]??[];
    return <div className={styles.socialReveal} data-feed-social={p.slug} data-open={show} inert={!show} aria-hidden={!show}>
      <div className={styles.socialRevealInner}>
        <div className={styles.socialSurface}>
          <svg className={styles.socialOutline} viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><path d="M 945 0 C 945 120 975 130 975 300 V 600 Q 975 1000 910 1000 H 90 Q 25 1000 25 600 V 300 C 25 130 55 120 55 0" fill="none" stroke="#fff" strokeOpacity=".64" strokeWidth="1.25" vectorEffect="non-scaling-stroke"/></svg>
          <div className={styles.socialArt} style={{backgroundImage:`url(${p.editorial})`}} aria-hidden="true"/>
          <div className={styles.socialContent}><div className={styles.socialTools}>
            <button type="button" aria-label={liked?"Убрать из моего стиля":"В мой стиль"} aria-pressed={liked} onClick={()=>toggleFav(p)}>{liked?<Check size={18}/>:<BookmarkPlus size={18}/>}<span>{liked?"В моём стиле":"В мой стиль"}</span></button>
            <button type="button" aria-label="Обсудить" aria-expanded={socialPanel==="discussion"&&show} onClick={()=>select("discussion")}><MessageCircle size={18}/><span>Обсудить{messages.length>0&&" · "+messages.length}</span></button>
            <button type="button" aria-label="Сообщество" aria-expanded={socialPanel==="community"&&show} onClick={()=>select("community")}><UsersRound size={18}/><span>Сообщество</span></button>
            <button type="button" aria-label="Образы с вещью" aria-expanded={socialPanel==="looks"&&show} onClick={()=>select("looks")}><Shirt size={18}/><span>Образы</span></button>
            <button type="button" aria-label="Ещё действия" aria-expanded={socialPanel==="more"&&show} onClick={()=>select("more")}><Ellipsis size={19}/></button>
          </div>
          {show&&socialPanel==="discussion"&&<div className={styles.socialDetail}>
            <strong>Обсуждение</strong><small>Демо · комментарии на этом устройстве</small>
            {messages.length?messages.map((message,i)=><p key={i}>{message}</p>):<p>Начните обсуждение первым.</p>}
            <form onSubmit={e=>{e.preventDefault();const value=draft.trim();if(!value)return;setComments(old=>({...old,[p.slug]:[...(old[p.slug]??[]),value]}));setDraft("");}}>
              <input aria-label="Комментарий" placeholder="Написать комментарий" value={draft} maxLength={400} onChange={e=>setDraft(e.target.value)}/>
              <button type="submit" disabled={!draft.trim()}>Добавить</button>
            </form>
          </div>}
          {show&&socialPanel==="community"&&<div className={styles.socialDetail}><strong>Сообщество</strong>{p.isFigma?<div className={styles.miniCommunity}><img src="/gb-home/horse.webp" alt=""/><div><b>Horse Community</b><small>Сообщество · пример из макета</small></div></div>:<p>Сообщество пока не привязано к этой вещи.</p>}</div>}
          {show&&socialPanel==="looks"&&<div className={styles.socialDetail}><strong>Образы с вещью</strong><p>Здесь появятся образы участников. Пока их нет.</p>{p.slug==="atelier-collaba"&&<a href="/constructor?mode=partner&productId=6&preview=k52&chooseBlank=1">Создать свой образ</a>}</div>}
          {show&&socialPanel==="more"&&<div className={styles.socialDetail}><button className={styles.socialShare} type="button" onClick={()=>void share(p)}><Share2 size={16}/> Поделиться</button></div>}</div>
        </div>
      </div>
    </div>;
  }
  function actions(p:Entry){
    const liked=fav.has(p.slug),added=saved.has(p.slug);
    return <div className={styles.quickActions}>
      <button type="button" aria-label={liked?"Убрать из избранного":"В избранное"} aria-pressed={liked} onClick={()=>toggleFav(p)}><Heart size={20} fill={liked?"currentColor":"none"}/></button>
      <button type="button" className={styles.quickAdd} aria-label={added?"Убрать из подборки":"Добавить в подборку"} aria-pressed={added} onClick={()=>toggleSave(p)}>{added?<Check size={23}/>:<Plus size={24}/>}</button>
      <button type="button" aria-label="Поделиться" onClick={()=>void share(p)}><Share2 size={19}/></button>
    </div>;
  }
  return <section className={styles.expandedCatalog} aria-label="Каталог изделий" data-expanded-catalog data-view={mode} aria-hidden={!open} inert={!open}>
    <svg ref={membrane} className={styles.catalogMembrane} data-catalog-membrane aria-hidden="true" focusable="false" preserveAspectRatio="none">
      <defs><clipPath id="gb-action-shape" clipPathUnits="objectBoundingBox"><path d="M .055 0 H .945 C .945 .12 .975 .13 .975 .30 V .60 Q .975 1 .91 1 H .09 Q .025 1 .025 .60 V .30 C .025 .13 .055 .12 .055 0 Z"/></clipPath><linearGradient id="gb-membrane-tint" x1="0" x2="0.9" y1="0" y2="1"><stop stopColor="#cbd2cc" stopOpacity=".14"/><stop offset="1" stopColor="#67746b" stopOpacity=".15"/></linearGradient></defs>
      <path ref={membranePath} fill="url(#gb-membrane-tint)" stroke="#d7dfd7" strokeOpacity=".35" strokeWidth="1.15" strokeLinejoin="round"><animate ref={membraneTween} attributeName="d" begin="indefinite" fill="remove" calcMode="spline" keyTimes="0;1" keySplines=".35 0 .65 1"/></path>
    </svg>
    <div className={styles.catalogToolbarSlot} data-toolbar-expanded={toolbarExpanded}>
      <div className={styles.catalogToolbarCompact} aria-hidden={toolbarExpanded} inert={toolbarExpanded}>
        <button type="button" ref={back} className={styles.compactBack} aria-label="Закрыть каталог" onClick={onClose}><ArrowLeft size={15} strokeWidth={1.8}/></button>
        <button type="button" className={styles.compactTools} aria-label="Открыть инструменты каталога" aria-expanded={toolbarExpanded} onClick={()=>setToolbarExpanded(true)}>
          <span>Все изделия</span><ArrowDownUp size={13}/><Heart size={13}/>{mode==="feed"?<LayoutGrid size={14}/>:<List size={14}/>}
        </button>
      </div>
      <div className={styles.catalogToolbar} aria-hidden={!toolbarExpanded} inert={!toolbarExpanded}>
      <button type="button" className={styles.catalogBack} aria-label="Закрыть каталог" onClick={onClose}><ArrowLeft size={22} strokeWidth={1.7}/></button>
      <span className={styles.catalogTitle}>Все изделия</span>
      <button type="button" aria-label={sort===0?"Сортировать по цене":sort===1?"Цена по убыванию":"Сбросить сортировку"} aria-pressed={sort!==0} onClick={()=>setSort(n=>((n+1)%3) as 0|1|2)}><ArrowDownUp size={18}/></button>
      <button type="button" aria-label="Только избранное" aria-pressed={favoriteOnly} onClick={()=>setFavoriteOnly(v=>!v)}><Heart size={18} fill={favoriteOnly?"currentColor":"none"}/></button>
      <button type="button" aria-label={mode==="feed"?"Сетка товаров":"Лента товаров"} onClick={()=>setMode(v=>v==="feed"?"grid":"feed")}>{mode==="feed"?<LayoutGrid size={21}/>:<List size={22}/>}</button>
    </div>
    </div>
    <div className={styles.catalogScroll} data-catalog-scroll data-flow="rest" ref={scroll} onPointerDown={()=>setToolbarExpanded(false)} onWheel={()=>setToolbarExpanded(false)}>
      {!list.length?<div className={styles.noProducts}>Ничего не найдено</div>:mode==="feed"?<div className={styles.feed}>
        {feedList.map((p,index)=><article ref={anchored&&p.isFigma?anchorRow:undefined} key={p.slug} className={styles.feedEntry} data-feed-product={p.slug} data-bud={anchored?(index===0?"above":p.isFigma?"source":"below"):"below"} data-actions={activeFeed===p.slug} data-figma={Boolean(p.isFigma)} data-anchor={anchored&&Boolean(p.isFigma)}>
          {anchored&&p.isFigma&&anchor?<div className={styles.anchorVisual} data-squircle-visual style={{height:anchor.height}}>
            <svg className={styles.squircleRim} data-squircle-rim aria-hidden="true"><path fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.25"/></svg>
            <img className={styles.anchorImage} src={"/gb-home/"+anchor.file.replace(/\.png$/,".webp")} alt="" draggable={false} onLoad={()=>{if(activeFeed===p.slug)samplePanelTint(p.slug)}} style={{height:anchor.imageHeight,top:anchor.imageTop,objectFit:anchor.cover?"cover":"fill"}}/>
            <button type="button" className={styles.feedHit} aria-label={p.name+" — реакции и действия"} aria-expanded={activeFeed===p.slug} onClick={()=>toggleActiveFeed(p)}/>
            <button type="button" className={styles.product+" "+styles.anchorProduct} aria-label={"Открыть "+p.name} onClick={()=>onProduct(p)}>
              <img src="/gb-home/lens.svg" className={styles.lens} alt=""/><div className={styles.productSurface}/><div className={styles.productImage}><img src={p.preview} alt=""/></div><span className={styles.productName}>Майка Horse Community</span>
            </button><span className={styles.anchorPrice}>{formatMoney(p.price)}</span>{activeFeed===p.slug&&feedActions(p)}
          </div>:<div className={styles.feedVisual} data-squircle-visual>
            <svg className={styles.squircleRim} data-squircle-rim aria-hidden="true"><path fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.25"/></svg>
            <img className={styles.editorial} src={anchor&&p.editorial==="/gb-home/"+anchor.file.replace(/\.png$/,".webp")?"/gb-home/campaign-underlay.webp":p.editorial} alt="" draggable={false} loading="eager" decoding="async" onLoad={()=>{if(activeFeed===p.slug)samplePanelTint(p.slug)}}/>
            <div className={styles.feedGradient}/>
            <div className={styles.editorialTitle}><span>GARMENT BURO</span><strong>{p.name}</strong></div>
            <button type="button" className={styles.feedHit} aria-label={p.name+" — реакции и действия"} aria-expanded={activeFeed===p.slug} onClick={()=>toggleActiveFeed(p)}/>
            <button type="button" className={styles.feedProduct} aria-label={"Открыть "+p.name} onClick={()=>onProduct(p)}>
              <div className={styles.garmentStage}><img src={p.preview} alt={p.name} draggable={false} loading="eager" decoding="async"/></div>
              <span className={styles.garmentCaption}><span>{p.name}</span><b>{formatMoney(p.price)}</b></span>
            </button>
            {activeFeed===p.slug&&feedActions(p)}
          </div>}
          {socialActions(p)}
        </article>)}
      </div>:<div className={styles.productGrid}>
        {list.map(p=><article key={p.slug} className={styles.gridEntry} data-grid-product={p.slug} data-figma={Boolean(p.isFigma)} data-selected={active===p.slug} style={{backgroundImage:"linear-gradient(#1b1b19b0,#1b1b1933),url("+p.editorial+")"}}>
          <div className={styles.gridPhotoWrap}>
            <button type="button" className={styles.gridPhoto} aria-label={"Открыть "+p.name} onClick={()=>onProduct(p)}><img src={p.preview} alt={p.name} draggable={false} loading="eager" decoding="async"/></button>
            <button type="button" className={styles.gridHeart} aria-label={fav.has(p.slug)?"Убрать из избранного":"В избранное"} aria-pressed={fav.has(p.slug)} onClick={()=>toggleFav(p)}><Heart size={16} fill={fav.has(p.slug)?"currentColor":"#777"} strokeWidth={1.6}/></button>
          </div>
          <button type="button" className={styles.gridCaption} aria-label={p.name+" — быстрые действия"} aria-expanded={active===p.slug} onClick={()=>setActive(a=>a===p.slug?null:p.slug)}><span>{p.name}</span><b>{formatMoney(p.price)}</b></button>
          {active===p.slug&&actions(p)}
        </article>)}
      </div>}
    </div>
    {toast&&<div className={styles.catalogToast} role="status">{toast}</div>}
  </section>;
}
