"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,ArrowDownUp,Heart,LayoutGrid,List,Plus,Check,Share2,Flame} from "lucide-react";
import {catalog} from "@/lib/catalog";
import {formatMoney} from "@/lib/utils";
import styles from "./GarmentBuroHome.module.css";

const photos=["campaign-snow.png","campaign-dark.png","campaign-blue.png","campaign-underlay.png","horse.png","campaign-snow.png"];
export type GBEntry=(typeof catalog)[number]&{editorial:string;preview:string;isFigma?:boolean};
// Exact Figma sample is only visible on the isolated Garment Buro design preview.
export const figmaSample:GBEntry={...catalog[0],slug:"figma-horse-community",name:"Майка Horse Community",description:"Авторский принт Horse Community",price:4300,image:"/gb-home/product.png",preview:"/gb-home/product.png",editorial:"/gb-home/campaign-snow.png",isFigma:true};
const items:GBEntry[]=[figmaSample,...catalog.map((p,i)=>({...p,editorial:"/gb-home/"+photos[(i+1)%photos.length],preview:p.slug==="atelier-collaba"?"/storefront/product/atelier-source.webp":"/storefront/catalog/"+p.slug+"-400.webp"}))];
type Entry=GBEntry;
export type CatalogAnchor={file:string;imageHeight:string;imageTop:string;cover:boolean;height:number;top:number;offset:number;gridOffset:number};

export function GarmentBuroCatalog({query,onClose,open,morph,onProduct,anchor}:{query:string;onClose:()=>void;open:boolean;morph:boolean;onProduct:(p:GBEntry)=>void;anchor:CatalogAnchor|null}){
  const [mode,setMode]=useState<"feed"|"grid">("feed");
  const [toolbarExpanded,setToolbarExpanded]=useState(false);
  const [fav,setFav]=useState<Set<string>>(()=>new Set());
  const [saved,setSaved]=useState<Set<string>>(()=>new Set());
  const [favoriteOnly,setFavoriteOnly]=useState(false);
  const [sort,setSort]=useState<0|1|2>(0);
  const [active,setActive]=useState<string|null>(null);
  const [activeFeed,setActiveFeed]=useState<string|null>(null);
  const [fire,setFire]=useState<Set<string>>(()=>new Set());
  const [toast,setToast]=useState("");
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const back=useRef<HTMLButtonElement>(null);
  const anchorRow=useRef<HTMLElement>(null);
  const userScrolling=useRef(false);
  useEffect(()=>{
    const el=scroll.current;
    if(!el||!open)return;
    const shell=el.closest<HTMLElement>("[data-gb-catalog]");
    if(!morph)userScrolling.current=false;
    let idle:ReturnType<typeof setTimeout>|undefined;
    let touchOrigin:number|null=null, fingerMoving=false;
    const intentional=()=>{userScrolling.current=true;};
    const settle=()=>{el.dataset.flow="rest";if(shell)shell.dataset.shellFlow="rest";};
    const moved=()=>{
      if(morph&&!userScrolling.current)return;
      if(el.dataset.flow!=="moving"){el.dataset.flow="moving";if(shell)shell.dataset.shellFlow="moving";}
      if(idle)clearTimeout(idle);
      if(!fingerMoving)idle=setTimeout(settle,160);
    };
    const touchStart=(event:TouchEvent)=>{intentional();touchOrigin=event.touches[0]?.clientY??null;fingerMoving=false;};
    const touchMove=(event:TouchEvent)=>{
      if(touchOrigin===null||event.touches.length!==1)return;
      if(Math.abs(event.touches[0].clientY-touchOrigin)>6){fingerMoving=true;moved();}
    };
    const touchEnd=()=>{touchOrigin=null;if(fingerMoving){fingerMoving=false;moved();}};

    el.addEventListener("scroll",moved,{passive:true});
    el.addEventListener("pointerdown",intentional,{passive:true});
    el.addEventListener("touchstart",touchStart,{passive:true});
    el.addEventListener("touchmove",touchMove,{passive:true});
    el.addEventListener("touchend",touchEnd,{passive:true});
    el.addEventListener("touchcancel",touchEnd,{passive:true});
    el.addEventListener("wheel",intentional,{passive:true});
    return ()=>{
      el.removeEventListener("scroll",moved);
      el.removeEventListener("pointerdown",intentional);
      el.removeEventListener("touchstart",touchStart);
      el.removeEventListener("touchmove",touchMove);
      el.removeEventListener("touchend",touchEnd);
      el.removeEventListener("touchcancel",touchEnd);
      el.removeEventListener("wheel",intentional);
      if(idle)clearTimeout(idle);settle();
    };
  },[open,mode,morph]);
  useEffect(()=>{if(open){userScrolling.current=false;setMode("feed");setToolbarExpanded(false);back.current?.focus({preventScroll:true})}},[open]);
  useEffect(()=>{scroll.current?.scrollTo({top:0});},[mode,query,sort,favoriteOnly]);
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
  useEffect(()=>{
    if(!open||!anchor||!anchored)return;
    const start=performance.now();let id=0;
    const align=(now:number)=>{
      if(userScrolling.current)return;
      const row=anchorRow.current,container=scroll.current;
      if(row&&container){const delta=row.getBoundingClientRect().top-anchor.top;if(Math.abs(delta)>.5)container.scrollTop+=delta;}
      if(now-start<570)id=requestAnimationFrame(align);
    };
    id=requestAnimationFrame(align);return()=>cancelAnimationFrame(id);
  },[open,anchor,anchored]);
  function notify(message:string){setToast(message);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(""),1800);}
  function toggleFav(p:Entry){setFav(before=>{const next=new Set(before);if(next.has(p.slug))next.delete(p.slug);else next.add(p.slug);return next;});}
  function toggleSave(p:Entry){const has=saved.has(p.slug);setSaved(before=>{const next=new Set(before);if(has)next.delete(p.slug);else next.add(p.slug);return next;});notify(has?"Убрано из подборки":"Добавлено в подборку");}
  async function share(p:Entry){
    const text=p.name+" · "+formatMoney(p.price);
    try{if(navigator.share){await navigator.share({title:p.name,text});return;}if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text);notify("Название и цена скопированы");return;}}catch(e){if(e instanceof Error&&e.name==="AbortError")return;}
    notify(text);
  }
  function toggleFire(p:Entry){setFire(before=>{const next=new Set(before);if(next.has(p.slug))next.delete(p.slug);else next.add(p.slug);return next;});}
  function feedActions(p:Entry){
    const liked=fav.has(p.slug),hot=fire.has(p.slug),added=saved.has(p.slug);
    return <div className={styles.feedQuickOverlay} data-feed-quick={p.slug}>
      <button type="button" aria-label="Лайк" aria-pressed={liked} onClick={()=>toggleFav(p)}><Heart size={16} fill={liked?"currentColor":"none"}/>{liked&&<small>1</small>}</button>
      <button type="button" aria-label="Реакция огонь" aria-pressed={hot} onClick={()=>toggleFire(p)}><Flame size={16} fill={hot?"currentColor":"none"}/>{hot&&<small>1</small>}</button>
      <button type="button" aria-label={added?"Убрать из подборки":"Добавить в подборку"} aria-pressed={added} onClick={()=>toggleSave(p)}>{added?<Check size={18}/>:<Plus size={19}/>}</button>
      <button type="button" aria-label="Поделиться" onClick={()=>void share(p)}><Share2 size={16}/></button>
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
          {anchored&&p.isFigma&&anchor?<div className={styles.anchorVisual} style={{height:anchor.height}}>
            <img className={styles.anchorImage} src={"/gb-home/"+anchor.file} alt="" draggable={false} style={{height:anchor.imageHeight,top:anchor.imageTop,objectFit:anchor.cover?"cover":"fill"}}/>
            <button type="button" className={styles.feedHit} aria-label={p.name+" — реакции и действия"} aria-expanded={activeFeed===p.slug} onClick={()=>setActiveFeed(a=>a===p.slug?null:p.slug)}/>
            <button type="button" className={styles.product+" "+styles.anchorProduct} aria-label={"Открыть "+p.name} onClick={()=>onProduct(p)}>
              <img src="/gb-home/lens.svg" className={styles.lens} alt=""/><div className={styles.productSurface}/><div className={styles.productImage}><img src={p.preview} alt=""/></div><span className={styles.productName}>Майка Horse Community</span>
            </button><span className={styles.anchorPrice}>{formatMoney(p.price)}</span>{activeFeed===p.slug&&feedActions(p)}
          </div>:<div className={styles.feedVisual}>
            <img className={styles.editorial} src={anchor&&p.editorial==="/gb-home/"+anchor.file?"/gb-home/campaign-underlay.png":p.editorial} alt="" draggable={false} loading="lazy"/>
            <div className={styles.feedGradient}/>
            <div className={styles.editorialTitle}><span>GARMENT BURO</span><strong>{p.name}</strong></div>
            <button type="button" className={styles.feedHit} aria-label={p.name+" — реакции и действия"} aria-expanded={activeFeed===p.slug} onClick={()=>setActiveFeed(a=>a===p.slug?null:p.slug)}/>
            <button type="button" className={styles.feedProduct} aria-label={"Открыть "+p.name} onClick={()=>onProduct(p)}>
              <div className={styles.garmentStage}><img src={p.preview} alt={p.name} draggable={false} loading="lazy"/></div>
              <span className={styles.garmentCaption}><span>{p.name}</span><b>{formatMoney(p.price)}</b></span>
            </button>
            {activeFeed===p.slug&&feedActions(p)}
          </div>}
        </article>)}
      </div>:<div className={styles.productGrid}>
        {list.map(p=><article key={p.slug} className={styles.gridEntry} data-grid-product={p.slug} data-figma={Boolean(p.isFigma)} data-selected={active===p.slug} style={{backgroundImage:"linear-gradient(#1b1b19b0,#1b1b1933),url("+p.editorial+")"}}>
          <div className={styles.gridPhotoWrap}>
            <button type="button" className={styles.gridPhoto} aria-label={"Открыть "+p.name} onClick={()=>onProduct(p)}><img src={p.preview} alt={p.name} draggable={false} loading="lazy"/></button>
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
