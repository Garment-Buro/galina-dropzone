"use client";

import {useCallback,useEffect,useRef,useState, type CSSProperties} from "react";
import Link from "next/link";
import {Search} from "lucide-react";
import styles from "./GarmentBuroHome.module.css";

const asset=(file:string)=>"/gb-home/"+file;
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
const avatars=["avatar-liza.png","avatar-middle.png","avatar-right.png"];

function CardHeader({title}:{title:string}){
  return <div className={styles.cardHeader}><h2>{title}</h2><img src={asset("open.svg")} alt="" width={28} height={28}/></div>;
}
function Picture({file,className,alt=""}:{file:string;className?:string;alt?:string}){
  return <img className={className} src={asset(file)} alt={alt} draggable={false}/>;
}
export function GarmentBuroHome(){
  const [slide,setSlide]=useState(0);
  const [query,setQuery]=useState("");
  const hero=useRef<HTMLDivElement>(null),heroImage=useRef<HTMLImageElement>(null);
  const left=useRef<HTMLCanvasElement>(null),right=useRef<HTMLCanvasElement>(null);
  const touch=useRef<{x:number;y:number}|null>(null);
  const campaign=campaigns[slide];
  const paintContinuation=useCallback(()=>{
    const image=heroImage.current,host=hero.current;
    if(!image||!host||!image.complete||!image.naturalWidth)return;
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
    for(const canvas of [left.current,right.current]){
      if(!canvas)continue;
      const cr=canvas.getBoundingClientRect();
      if(cr.width<1||cr.height<1)continue;
      const width=Math.round(cr.width*2),height=Math.round(cr.height*2);
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
      const ctx=canvas.getContext("2d");if(!ctx)continue;
      const x=Math.max(0,Math.min(image.naturalWidth-1,(cr.left-rx)*sx));
      const sw=Math.max(1,Math.min(cr.width*sx,image.naturalWidth-x));
      ctx.clearRect(0,0,width,height);
      ctx.drawImage(image,x,y,sw,sh,0,0,width,height);
      canvas.dataset.source=campaign.file;
    }
  },[campaign.file]);
  useEffect(()=>{
    const ro=new ResizeObserver(paintContinuation);
    for(const el of [hero.current,left.current,right.current])if(el)ro.observe(el);
    paintContinuation();
    return ()=>ro.disconnect();
  },[paintContinuation]);
  const advance=(direction:number)=>setSlide(n=>(n+direction+campaigns.length)%campaigns.length);
  const showCommunities=communities.filter(c=>!query||c.name.toLowerCase().includes(query.toLowerCase()));
  return <main className={styles.screen} data-gb-home>
    <div className={styles.backdrop} aria-hidden="true">
      <Picture file="wallpaper-original.png" className={styles.wallpaper}/>
      <Picture file="wallpaper.png" className={styles.wallpaperBlur}/>
    </div>
    <div className={styles.wordmark} aria-label="Garment Buro">GARMENT&nbsp;&nbsp; BURO</div>
    <div className={styles.content}>
      <label className={styles.search}><Search size={16} aria-hidden="true"/><input value={query} onChange={e=>setQuery(e.target.value)} type="search" placeholder="Найти вещь, автора или сообщество" aria-label="Поиск"/></label>
      <section ref={hero} className={styles.catalog} data-gb-catalog aria-label="Каталог"
        onTouchStart={e=>{touch.current={x:e.touches[0].clientX,y:e.touches[0].clientY}}}
        onTouchEnd={e=>{const t=touch.current;touch.current=null;if(!t)return;const x=e.changedTouches[0].clientX-t.x,y=e.changedTouches[0].clientY-t.y;if(Math.max(Math.abs(x),Math.abs(y))>42)advance((Math.abs(x)>Math.abs(y)?x:y)<0?1:-1);}}>
        <Picture file="campaign-underlay.png" className={styles.catalogUnderlay}/>
        <img key={campaign.file} ref={heroImage} data-cover={slide===2} src={asset(campaign.file)} alt="" className={styles.campaign} style={{height:campaign.height,top:campaign.top,objectFit:slide===2?"cover":"fill"}} onLoad={paintContinuation} draggable={false}/>
        <CardHeader title="Каталог"/>
        <div className={styles.pagination} aria-label="Фотографии каталога">
          {campaigns.map((_,i)=><button type="button" aria-label={"Фото "+(i+1)} aria-pressed={i===slide} key={i} onClick={()=>setSlide(i)}><Picture file={i===slide?"dot-active.svg":"dot.svg"}/></button>)}
          {Array.from({length:5},(_,i)=><span key={i}><Picture file="dot.svg"/></span>)}
        </div>
        <div className={styles.product}>
          <Picture file="lens.svg" className={styles.lens}/>
          <div className={styles.productSurface}/>
          <div className={styles.productImage}><Picture file="product.png"/></div>
          <div className={styles.productName}>Худи Nikita Moiseev</div>
        </div>
      </section>
      <div className={styles.grid}>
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
        <Link href={constructor} className={styles.create} data-gb-create><Picture file="add.svg"/><span>Создай образ</span></Link>
      </div>
    </div>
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
