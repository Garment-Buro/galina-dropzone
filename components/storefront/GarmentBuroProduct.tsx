"use client";

import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {formatMoney} from "@/lib/utils";
import type {GBEntry} from "./GarmentBuroCatalog";
import styles from "./GarmentBuroHome.module.css";

const asset=(file:string)=>"/gb-home/"+file;
const constructor="/constructor?mode=partner&productId=6&preview=k52&chooseBlank=1";
export function GarmentBuroProduct({product,onBack}:{product:GBEntry;onBack:()=>void}){
  const [expanded,setExpanded]=useState(false);
  const [zoom,setZoom]=useState(false);
  const [notice,setNotice]=useState("");
  const back=useRef<HTMLButtonElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const touch=useRef<number|null>(null);
  useEffect(()=>{back.current?.focus({preventScroll:true});return()=>{if(timer.current)clearTimeout(timer.current)}},[]);
  const horse=product.isFigma;
  const canCustomize=product.slug==="atelier-collaba";
  const creator=horse?"Horse Community":"Garment Buro";
  const creatorSubtitle=horse?"Клуб верховой езды":"Коллекция изделий";
  const description=horse?"Авторский принт Horse Community. Сделано лошадьми для лошадей. Будь с нами в движении. Декоративная фурнитура / эффект выстиранности. Деликатная стирка в холодной воде.":product.description;
  function notify(message:string){setNotice(message);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>setNotice(""),2600);}
  return <section className={styles.detailPanel} data-product-detail data-description-open={expanded} aria-label={"Карточка изделия "+product.name}>
    <div className={styles.detailPhoto} onTouchStart={e=>{touch.current=e.touches[0].clientX}} onTouchEnd={e=>{if(touch.current!==null&&Math.abs(e.changedTouches[0].clientX-touch.current)>48)setZoom(v=>!v);touch.current=null;}}>
      <button ref={back} type="button" className={styles.detailBack} aria-label="Назад в каталог" onClick={onBack}><img alt="" src={asset("detail-back.svg")}/></button>
      <img className={styles.detailGarment} data-figma={horse} data-zoom={zoom} src={product.preview} alt={product.name} draggable={false}/>
      {expanded&&<><button type="button" className={styles.photoPrev} aria-label={zoom?"Показать изделие целиком":"Рассмотреть изделие"} onClick={()=>setZoom(v=>!v)}><img alt="" src={asset("detail-chevron.svg")}/></button>
      <button type="button" className={styles.photoNext} aria-label={zoom?"Уменьшить фото":"Увеличить фото"} onClick={()=>setZoom(v=>!v)}><img alt="" src={asset("detail-chevron.svg")}/></button></>}
    </div>
    <div className={styles.detailMeta}>
      <div className={styles.detailHeading}><h2>{product.name}</h2><strong>{formatMoney(product.price)}</strong></div>
      <div className={styles.detailDivider}><img src={asset("detail-line.svg")} alt=""/></div>
      <button type="button" className={styles.descriptionToggle} aria-expanded={expanded} aria-controls="gb-product-description" onClick={()=>setExpanded(v=>!v)}><span>Описание</span><img src={asset("detail-caret.svg")} alt=""/></button>
      <div id="gb-product-description" className={styles.detailDescription} data-expanded={expanded}>
        <div className={styles.detailSpecs}><span>{horse?"Свободный крой":"Индивидуальные параметры"}</span><span>{horse?"Состав 100 % хлопок":"Размеры "+product.sizes[0]+"–"+product.sizes.at(-1)}</span></div>
        <p>{description}</p>
      </div>
      <div className={styles.creatorSlot} aria-hidden={expanded} inert={expanded}>
        <button type="button" className={styles.creatorCard} aria-label={creator} onClick={()=>notify("Страница автора будет подключена отдельно")}>
          <div className={styles.creatorPicture}><img src={horse?asset("horse.png"):asset("logo.png")} alt="" draggable={false}/></div>
          <div className={styles.creatorText}><strong>{creator}</strong><span>{creatorSubtitle}</span></div>
          <img className={styles.creatorArrow} src={asset("detail-creator-arrow.svg")} alt=""/>
        </button>
      </div>
    </div>
    <div className={styles.detailActions}>
      <button type="button" className={styles.detailCart} onClick={()=>notify("Сначала настройте изделие и укажите индивидуальные параметры")}>В корзину</button>
      {canCustomize?<Link className={styles.detailCustomize} href={constructor}><img src={asset("detail-settings.svg")} alt=""/><span>Настроить под себя</span></Link>:<button type="button" className={styles.detailCustomize} onClick={()=>notify("Настройка этой модели пока не подключена в К52")}><img src={asset("detail-settings.svg")} alt=""/><span>Настроить под себя</span></button>}
    </div>
    {notice&&<div className={styles.detailToast} role="status">{notice}</div>}
  </section>;
}
