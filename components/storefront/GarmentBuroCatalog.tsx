"use client";

import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,ArrowDownUp,Heart,LayoutGrid,List,Plus,Check,Share2,BookmarkPlus,MessageCircle,UsersRound,Shirt,Ellipsis} from "lucide-react";
import {catalog} from "@/lib/catalog";
import {formatMoney} from "@/lib/utils";
import styles from "./GarmentBuroHome.module.css";
import {gbSquirclePath,gbSquircleSideInset} from "@/lib/gb-squircle";

const emojiReactions=[{emoji:"🔥",label:"Реакция огонь"},{emoji:"❤️",label:"Лайк"},{emoji:"😍",label:"Влюблён"},{emoji:"👀",label:"Интересно"},{emoji:"🤯",label:"Вау"}];
const photos=["campaign-snow.webp","campaign-dark.webp","campaign-blue.webp","campaign-underlay.webp","horse.webp","campaign-snow.webp"];
export type GBEntry=(typeof catalog)[number]&{editorial:string;preview:string;isFigma?:boolean};
// Exact Figma sample is only visible on the isolated Garment Buro design preview.
export const figmaSample:GBEntry={...catalog[0],slug:"figma-horse-community",name:"Майка Horse Community",description:"Авторский принт Horse Community",price:4300,image:"/gb-home/product.webp",preview:"/gb-home/product.webp",editorial:"/gb-home/campaign-snow.webp",isFigma:true};
const items:GBEntry[]=[figmaSample,...catalog.map((p,i)=>({...p,editorial:"/gb-home/"+photos[(i+1)%photos.length],preview:p.slug==="atelier-collaba"?"/storefront/product/atelier-source.webp":"/storefront/catalog/"+p.slug+"-400.webp"}))];
type Entry=GBEntry;
export type CatalogAnchor={file:string;imageHeight:string;imageTop:string;cover:boolean;height:number;top:number;offset:number;gridOffset:number;gridShift:number;logoShift:number;previousScroll:number;dockShift:number};

// One continuous exterior envelope, with a fixed, monotonic path topology.
// Each y has exactly one left and one right edge. Clipped cards and an
// animating action flap cannot send the path backwards or draw a stray line.
type MembraneShape={top:number;bottom:number;left:number;right:number;fullHeight:number;offset:number;isFlap?:boolean};
function prepareGlassOutline(width:number,height:number,shapes:MembraneShape[]) {
  const x=.65,y=.65,w=width-.65,h=height-.65,r=Math.min(23,width/3,height/3);
  const n=(v:number)=>Math.round(v*10)/10;
  const count=Math.max(2,Math.ceil((h-y-2*r)/2.5));
  const ys=Array.from({length:count+1},(_,i)=>y+r+(h-y-2*r)*i/count);
  const lefts:number[]=[],rights:number[]=[];
  // The actual clipped silhouettes are the only source of geometry.
  // Limit inward travel between two touching shapes, then relax the resulting
  // profile outward. This leaves an elastic bridge, not a tracing line
  // crossing the top/bottom of a card or floating through its contents.
  for(const yy of ys){
    let l=w-42,rr=x+42,found=false;
    for(const s of shapes){
      const distance=yy<s.top?s.top-yy:yy>s.bottom?yy-s.bottom:0;
      if(distance>5)continue;
      const yyLocal=Math.max(0,Math.min(s.fullHeight,s.offset+Math.max(s.top,Math.min(s.bottom,yy))-s.top));
      const inset=gbSquircleSideInset(s.right-s.left,s.fullHeight,yyLocal);
      l=Math.min(l,s.left+inset-1.6);rr=Math.max(rr,s.right-inset+1.6);found=true;
    }
    // No pinched needle between the drop-down glass and the next card.
    // The overlap gives the glass its own curve; the continuous outer wrap
    // bridges the lower junction with a shallower, wide rounded shoulder.
    let cap=42;
    for(const shape of shapes)if(shape.isFlap){
      const distance=Math.abs(yy-shape.bottom);
      const u=Math.max(0,Math.min(1,distance/44));
      cap=Math.min(cap,18+24*u*u*(3-2*u));
    }
    lefts.push(found?Math.max(x,Math.min(x+cap,l)):x);
    rights.push(found?Math.min(w,Math.max(w-cap,rr)):w);
  }
  // An outward-only smoothing/bridge, also safe in gaps and at partially
  // visible first/last rows. Two passes constrain slopes without ever moving
  // the outline through a visible surface.
  const limit=1.2;
  for(let i=1;i<ys.length;i++){const dy=(ys[i]-ys[i-1])*limit;lefts[i]=Math.min(lefts[i],lefts[i-1]+dy);rights[i]=Math.max(rights[i],rights[i-1]-dy);}
  for(let i=ys.length-2;i>=0;i--){const dy=(ys[i+1]-ys[i])*limit;lefts[i]=Math.min(lefts[i],lefts[i+1]+dy);rights[i]=Math.max(rights[i],rights[i+1]-dy);}
  // The straight slope limiter alone produces a pointed waist. Round the
  // junction with a finite gaussian and a C1 soft minimum; the border always
  // stays outside the real silhouette, including through the flap transition.
  // Work in inward distances for symmetric behavior on both sides.
  const soften=(insets:number[])=>{
    const sigma=6.5,radius=18,step=(ys[count]-ys[0])/count;
    const k=3;
    return insets.map((raw,i)=>{
      let sum=0,weights=0;
      const span=Math.ceil(radius/Math.max(.5,step));
      for(let j=Math.max(0,i-span);j<=Math.min(count,i+span);j++){
        const d=ys[j]-ys[i],weight=Math.exp(-d*d/(2*sigma*sigma));
        weights+=weight;sum+=insets[j]*weight;
      }
      const avg=sum/Math.max(weights,1e-6);
      const h=Math.max(0,k-Math.abs(raw-avg))/k;
      const v=Math.min(raw,avg)-k*h*h/4;
      // Smoothly meet the straight outer edge, no abrupt slope at zero.
      const e=1.5;
      return v<=0?0:v<e?v*v/(2*e):v-e/2;
    });
  };
  const lp=soften(lefts.map(v=>v-x)),rp=soften(rights.map(v=>w-v));
  const leftProfile=lp.map(v=>x+v),rightProfile=rp.map(v=>w-v);
  const yValues=ys.map(n);
  return (depth:number)=>{
  const t=Math.max(0,Math.min(1,depth/14));
  const mix=(v:number,edge:number,i:number)=>{const end=Math.min(1,i/8,(count-i)/8);return n(edge+(v-edge)*t*end)};
  let d=`M ${n(x+r)} ${n(y)} H ${n(w-r)} Q ${n(w)} ${n(y)} ${n(w)} ${n(y+r)}`;
  for(let i=1;i<=count;i++)d+=` L ${mix(rightProfile[i],w,i)} ${yValues[i]}`;
  d+=` Q ${n(w)} ${n(h)} ${n(w-r)} ${n(h)} H ${n(x+r)} Q ${n(x)} ${n(h)} ${n(x)} ${n(h-r)}`;
  for(let i=count-1;i>=0;i--)d+=` L ${mix(leftProfile[i],x,i)} ${yValues[i]}`;
  return d+` Q ${n(x)} ${n(y)} ${n(x+r)} ${n(y)} Z`;
  };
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
      if(surface){
        const sw=visual.clientWidth,inset=9;
        // The entire lower squircle retains its dimensions as it travels
        // down from behind the photo. The reveal height alone is animated.
        const content=surface.querySelector<HTMLElement>("."+styles.socialContent);
        const target=content?.offsetHeight??48;
        const fullHeight=Math.max(h,target+76);
        const flapKey=sw+":"+fullHeight;
        if(surface.dataset.shapeKey!==flapKey){
          surface.style.setProperty("--flap-surface-height",fullHeight+"px");
          surface.style.clipPath=`path("${gbSquirclePath(sw-inset*2,fullHeight,38,inset,0)}")`;
          surface.dataset.shapeKey=flapKey;surface.dataset.fullHeight=String(fullHeight);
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
    let depth=0,width=0,height=0,shapes:MembraneShape[]=[],flapCount=0;
    let motionTimer:ReturnType<typeof setTimeout>|undefined;
    let animationFrame=0,outline:((depth:number)=>string)|null=null;
    // WebKit's SMIL path interpolation failed our geometry test outright:
    // both computed d and sampled SVG points stayed at the target. iOS uses
    // WebKit even for browsers with other branding. Interpolate the cached
    // edge profile there; this never measures layout or redraws photos.
    const manualMotion=/AppleWebKit/.test(navigator.userAgent)&&(!/Chrome\/|Chromium\/|Edg\//.test(navigator.userAgent)||/iPhone|iPad|iPod/.test(navigator.userAgent));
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
      const nextShapes:MembraneShape[]=[];flapCount=0;
      for(const row of rows){
        const visual=row.querySelector<HTMLElement>("[data-squircle-visual]");
        const vr=visual?.getBoundingClientRect();
        if(vr&&vr.height>1&&vr.bottom>b.top-6&&vr.top<b.bottom+6){
          nextShapes.push({top:vr.top-b.top,bottom:vr.bottom-b.top,left:vr.left-b.left,right:vr.right-b.left,fullHeight:vr.height,offset:0});
        }
        const flap=row.querySelector<HTMLElement>("."+styles.socialSurface);
        const fr=flap?.getBoundingClientRect(),rr=flap?.closest("[data-feed-social]")?.getBoundingClientRect();
        if(fr&&rr&&flap?.dataset.fullHeight){
          const rowTop=row.getBoundingClientRect().top;const top=Math.max(fr.top,rowTop),bottom=Math.min(fr.bottom,rr.bottom),fullHeight=Number(flap.dataset.fullHeight);
          if(rr.height>1&&bottom-top>1&&bottom>b.top-6&&top<b.bottom+6&&Number.isFinite(fullHeight)){
            nextShapes.push({top:top-b.top,bottom:bottom-b.top,left:fr.left-b.left+9,right:fr.right-b.left-9,fullHeight,offset:fullHeight-fr.height+top-fr.top,isFlap:true});
            flapCount++;
          }
        }
      }
      shapes=nextShapes;outline=prepareGlassOutline(width,height,shapes);
    };
    const stopMotion=()=>{
      if(motionTimer)clearTimeout(motionTimer);
      if(animationFrame){cancelAnimationFrame(animationFrame);animationFrame=0;}
      if(motion){depth=currentDepth();motion=null;}
      if(!manualMotion)try{membraneTween.current?.endElement()}catch{}
    };
    const draw=(value:number)=>{
      if(width<2||height<2)return;
      stopMotion();depth=value;
      if(outline)membranePath.current?.setAttribute("d",outline(depth));
      if(membrane.current){membrane.current.dataset.depth=String(Math.round(depth*10)/10);membrane.current.dataset.seams=String(shapes.length);membrane.current.dataset.flapJoints=String(flapCount);membrane.current.dataset.bending="false";}
    };
    // Native SVG interpolation where reliable; otherwise cached-profile motion.
    // Neither path reads layout or triggers React rendering on animation frames.
    const bend=(target:number,refresh=false)=>{
      stopMotion();
      if(refresh)measure();
      if(reduced||Math.abs(depth-target)<.05){draw(target);return;}
      const path=membranePath.current,tween=membraneTween.current,profile=outline;
      if(!path||!profile){draw(target);return;}
      const duration=target===0?260:420,from=depth;
      const fromPath=profile(from),toPath=profile(target);
      motion={start:performance.now(),from,target,duration};
      if(membrane.current){membrane.current.dataset.depth=String(target);membrane.current.dataset.seams=String(shapes.length);membrane.current.dataset.flapJoints=String(flapCount);membrane.current.dataset.bending="true";membrane.current.dataset.motionEngine=manualMotion?"cached-profile":"native-svg";}
      const finish=()=>{motion=null;depth=target;animationFrame=0;if(membrane.current)membrane.current.dataset.bending="false";};
      if(manualMotion||!tween||typeof tween.beginElement!=="function"){
        path.setAttribute("d",fromPath);
        const tick=(now:number)=>{
          if(!motion)return;
          if(now-motion.start>=duration){path.setAttribute("d",toPath);finish();return;}
          path.setAttribute("d",profile(currentDepth()));
          animationFrame=requestAnimationFrame(tick);
        };
        animationFrame=requestAnimationFrame(tick);
      }else{
        path.setAttribute("d",toPath);
        tween.setAttribute("from",fromPath);tween.setAttribute("to",toPath);
        tween.setAttribute("dur",duration+"ms");tween.setAttribute("keySplines",target===0?".35 0 .65 1":".33 1 .68 1");
        try{tween.beginElement()}catch{draw(target);return;}
        motionTimer=setTimeout(finish,duration+20);
      }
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
    shapeRows();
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
