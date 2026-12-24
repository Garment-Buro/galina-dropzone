"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, X, Image as ImageIcon, Shirt, SwatchBook, ShoppingBag, MessageSquare, Bookmark, ArrowRight, LoaderCircle } from "lucide-react";
import { CONSTRUCTOR_CATEGORIES } from "@/lib/gb-constructor/config/categories";
import type { K52FabricPreview } from "@/lib/gb-constructor/pattern-renderer/layout";
import type { GarmentFit, HardwareCategory, HardwareVariant, TextDecoration } from "@/lib/gb-constructor/types";
import { DecorationOptionCard, TextOptionCards, UploadDecorationCard } from "./DecorationOptionCard";
import styles from "./PatternWorkspace.module.css";
import { K52InlineBasePicker } from "./ModelPicker";

const sections = [
    { key: "design", label: "Дизайн", Icon: ImageIcon },
    { key: "fit", label: "Посадка", Icon: Shirt },
    { key: "fabric", label: "Ткань", Icon: SwatchBook },
] as const;

export type K52Section = typeof sections[number]["key"]|"order";
export type K52OrderIntent="composition"|"comment"|"checkout";

export function K52Navigation({ current, expanded, onSelect,baseSelected=true }: {
    baseSelected?:boolean;
    current: K52Section;
    expanded: boolean;
    onSelect: (section: K52Section) => void;
}) {
    const tap=useRef<{id:number;key:K52Section;x:number;y:number}|null>(null);
    const activated=useRef<{key:K52Section;at:number}|null>(null);
    return <nav className={styles.mainNav} aria-label="Разделы конструктора К52">
        {sections.map(({ key, label, Icon }) => <button key={key} type="button" disabled={!baseSelected&&key!=="design"} data-selected={current === key || undefined}
            aria-pressed={expanded && current === key} aria-controls="k52-bottom-sheet"
            onPointerDown={event=>{
                activated.current=null;
                if(event.pointerType==="touch")tap.current={id:event.pointerId,key,x:event.clientX,y:event.clientY};
            }}
            onPointerCancel={()=>tap.current=null}
            onPointerUp={event=>{
                const start=tap.current;tap.current=null;
                if(start?.id!==event.pointerId||start.key!==key||Math.hypot(event.clientX-start.x,event.clientY-start.y)>8)return;
                // Some mobile browsers suppress the click immediately after
                // a captured sheet drag. Activate a real touch tap exactly once.
                activated.current={key,at:performance.now()};onSelect(key);
            }}
            onClick={event=>{
                if(event.detail!==0&&activated.current?.key===key&&performance.now()-activated.current.at<500)return;
                onSelect(key);
            }}>
            <Icon size={22} strokeWidth={1.65} aria-hidden="true" /><span>{label}</span>
        </button>)}
    </nav>;
}

export function K52OrderPill({total,partial,active,onOpen}:{total:number|null;partial:boolean;active:boolean;onOpen:(intent:K52OrderIntent)=>void}){
    const touch=useRef<{id:number;x:number;y:number}|null>(null);
    const last=useRef(0);
    const price=total===null?"-":(partial?"от ":"")+formatK52Money(total);
    return <button type="button" className={styles.orderPill} data-order-pill data-active={active||undefined}
        aria-label={"Комплектация и заказ, "+price} aria-expanded={active}
        onPointerDown={event=>{last.current=0;if(event.pointerType==="touch")touch.current={id:event.pointerId,x:event.clientX,y:event.clientY};}}
        onPointerCancel={()=>{touch.current=null;}}
        onPointerUp={event=>{
            const start=touch.current;touch.current=null;
            if(start?.id!==event.pointerId)return;
            last.current=performance.now();
            if(Math.hypot(event.clientX-start.x,event.clientY-start.y)<=8)onOpen("composition");
        }}
        onClick={event=>{if(event.detail!==0&&last.current&&performance.now()-last.current<500)return;onOpen("composition");}}>
        <span className={styles.pillComposition}>Комплектация</span>
        <MessageSquare className={styles.pillComment} size={14} strokeWidth={1.7} aria-hidden="true"/>
        <span className={styles.pillPrice}><ShoppingBag size={15} strokeWidth={1.8} aria-hidden="true"/><strong>{price}</strong></span>
    </button>;
}

export type K52Catalog = {
    sizes: { size: string; stock: number }[];
    pickSize: (size: string) => void;
    sizeRequest?: { size: string };
    fit: GarmentFit;
    onFit: (value: GarmentFit) => void;
    category: HardwareCategory;
    variants: readonly HardwareVariant[];
    onCategory: (category: HardwareCategory) => void;
    price: (variant: HardwareVariant) => string;
    canUpload: boolean;
    productName: string;
    basePrice: number | null;
    pixelsPerCm: {x:number;y:number};
    comment: string;
    onComment: (value:string)=>void;
};

const printGroups=[
    {id:"all",label:"Все"},
    {id:"winter",label:"Новый год"},
    {id:"anime",label:"Аниме"},
    {id:"grunge",label:"Гранж"},
    {id:"vintage",label:"Винтаж"},
    {id:"type",label:"Типографика"},
    {id:"nature",label:"Природа"},
] as const;
type PrintGroup=typeof printGroups[number]["id"];
function printGroup(variant:HardwareVariant):PrintGroup{
    // Use real metadata where supplied; only classify known fixtures or
    // unambiguous names, never imply that an empty category has designs.
    if(variant.printCategory&&printGroups.some(g=>g.id===variant.printCategory))return variant.printCategory as PrintGroup;
    const name=variant.name.toLowerCase();
    if(/новый год|christmas|winter|зимн|елоч|ёлоч/.test(name))return "winter";
    if(/аниме|anime|manga|манга/.test(name))return "anime";
    if(/гранж|grunge|distressed/.test(name))return "grunge";
    if(/винтаж|vintage|retro|ретро/.test(name))return "vintage";
    if(/типограф|letter|varsity|slogan|текст/.test(name))return "type";
    if(/природ|mountain|nature|горы|ландшафт/.test(name)||/^\/gb-constructor\/decorations\/prints\/[1-7]\.webp$/.test(variant.src))return "nature";
    return "all";
}
export function K52DesignCatalog({ catalog, finish, isText, onTextCategory, onText, fileTiles, selected, canAdd, onAdd, onUpload, printPrice, onRemoveUpload,baseCategory,baseSelected,basePickerExpanded,onBaseCategory,onChooseBase }: {
    baseCategory:boolean;
    basePickerExpanded:boolean;
    baseSelected:boolean;
    onBaseCategory:()=>void;
    onChooseBase:()=>void;
    catalog: K52Catalog;
    finish?: ReactNode;
    isText: boolean;
    onTextCategory: () => void;
    onText: (font: TextDecoration["fontId"], editable: boolean) => void;
    fileTiles: readonly { id: string; name: string; image: string }[];
    selected: ReadonlySet<string>;
    canAdd: boolean;
    onAdd: (id: string) => void;
    onUpload: () => void;
    printPrice: (id:string)=>string;
    onRemoveUpload: (id:string)=>void;
}) {
    const [printFilter,setPrintFilter]=useState<PrintGroup>("all");
    const isPrints=!baseCategory&&!isText&&catalog.category==="prints";
    const ready=catalog.variants.filter(v=>printFilter==="all"||printGroup(v)===printFilter);
    const card=(variant:HardwareVariant,variantMode:"rail"|"grid")=><DecorationOptionCard key={variant.id} variant={variantMode} decoration={variant}
        priceLabel={variant.categoryId==="prints"?printPrice(variant.id):catalog.price(variant)} selected={selected.has(variant.id)} disabled={!canAdd&&!selected.has(variant.id)} onSelect={onAdd}/>;
    const uploadCard=({id,name,image}:{id:string;name:string;image:string},mode:"grid"|"rail")=><div key={id} className={styles.uploadedCard} data-upload-card>
        <DecorationOptionCard variant={mode} priceLabel={printPrice(id)} selected={selected.has(id)} disabled={!canAdd&&!selected.has(id)} onSelect={onAdd}
            decoration={{id,name,src:image,categoryId:"prints",price:0,defaultWidth:92}}/>
        <button type="button" className={styles.removeUploaded} data-delete-uploaded aria-label={"Удалить фото "+name}
            onClick={()=>onRemoveUpload(id)}><X size={15} strokeWidth={2.2} aria-hidden="true"/></button>
    </div>;
    return <>
        <div className={styles.catalogCategories} data-dock-horizontal role="group" aria-label="Категории дизайна">
            <button type="button" aria-pressed={baseCategory} onClick={onBaseCategory}>Основа</button>
            <button type="button" disabled={!baseSelected} aria-pressed={!baseCategory&&isText} onClick={onTextCategory}>Текст</button>
            {CONSTRUCTOR_CATEGORIES.map(({ id, name }) => <button key={id} type="button"
                disabled={!baseSelected} aria-pressed={!baseCategory&&!isText && catalog.category === id} onClick={event => {
                    event.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
                    catalog.onCategory(id);
                }}>{id === "rivets" ? "Заклёпки" : name}</button>)}
        </div>
        {baseCategory&&(basePickerExpanded?<K52InlineBasePicker selected={baseSelected} onSelect={onChooseBase}/>:<div className={styles.baseCatalog} data-base-catalog>
            <button type="button" data-dock-press data-base-choice aria-pressed={baseSelected} className={styles.baseChoice} onClick={onBaseCategory}>
                <span className={styles.basePhoto}><img src="/gb-constructor/models/oversize-front.jpeg" alt="" draggable={false}/>{baseSelected&&<i><Check size={14} strokeWidth={2.5}/></i>}</span>
                <span className={styles.baseInfo}><strong>{catalog.productName||"Худи оверсайз на молнии"}</strong><small>{catalog.basePrice===null?"Цена уточняется":formatK52Money(catalog.basePrice)}</small></span>
            </button>
        </div>)}
        {isPrints&&<div className={styles.expandedPrintCatalog} data-native-print-body>
            {(catalog.canUpload||fileTiles.length>0)&&<div className={styles.uploadedPrints}>
                <h3>Мои принты</h3>
                <div className={fileTiles.length ? styles.catalogGrid : styles.catalogRail} data-uploaded-prints data-dock-horizontal={fileTiles.length===0||undefined}>
                    {catalog.canUpload&&<UploadDecorationCard variant={fileTiles.length?"grid":"rail"} onUpload={onUpload}/>}
                    {fileTiles.map(file=>uploadCard(file,"grid"))}
                </div>
            </div>}
            <h3>Готовые принты</h3>
            <div className={styles.printFilters} data-dock-horizontal role="group" aria-label="Категории принтов">
                {printGroups.map(group=><button type="button" key={group.id} aria-pressed={printFilter===group.id} onClick={(event)=>{setPrintFilter(group.id);event.currentTarget.scrollIntoView({block:"nearest",inline:"nearest"});}}>{group.label}</button>)}
            </div>
            {ready.length?<div className={styles.catalogGrid} role="group" aria-label="Готовые принты">{ready.map(v=>card(v,"grid"))}</div>:<p className={styles.catalogEmpty}>В этой категории пока нет принтов.</p>}
        </div>}
        {!baseCategory&&((!isText && finish) || <div key={isText ? "text" : catalog.category} className={styles.catalogRail} data-dock-horizontal data-compact-prints={isPrints||undefined} data-text={isText || undefined} role="group" aria-label={isText ? "Шрифты" : "Элементы каталога"}>
            {isText ? <TextOptionCards onAdd={onText} /> : <>
                {catalog.canUpload && <UploadDecorationCard variant="rail" onUpload={onUpload} />}
                {catalog.category === "prints" && fileTiles.map(file=>uploadCard(file,"rail"))}
                {catalog.variants.map((variant) => <DecorationOptionCard key={variant.id} variant="rail" decoration={variant}
                    priceLabel={variant.categoryId==="prints"?printPrice(variant.id):catalog.price(variant)} selected={selected.has(variant.id)}
                    disabled={!canAdd && !selected.has(variant.id)} onSelect={onAdd} />)}
            </>}
        </div>)}
    </>;
}

export type K52CostItem={id:string;name:string;detail:string;price:number|null;kind:"print"|"decor";thumbnail?:HTMLCanvasElement;location?:string};
function OrderThumb({source}:{source?:HTMLCanvasElement}){
    const ref=useRef<HTMLCanvasElement>(null);
    useEffect(()=>{
        const canvas=ref.current,ctx=canvas?.getContext("2d");if(!canvas||!ctx||!source?.width||!source.height)return;
        ctx.clearRect(0,0,canvas.width,canvas.height);
        const scale=Math.min(canvas.width/source.width,canvas.height/source.height);
        const w=source.width*scale,h=source.height*scale;
        ctx.drawImage(source,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
    },[source]);
    return <span className={styles.orderThumb}>{source?<canvas ref={ref} width={80} height={80} aria-hidden="true"/>:<ImageIcon size={20} aria-hidden="true"/>}</span>;
}
function OrderCostGroup({label,items,onToggle}:{label:string;items:readonly K52CostItem[];onToggle:(expanded:boolean,count:number)=>void}){
    const [expanded,setExpanded]=useState(false);
    const total=items.reduce((sum,item)=>sum+(item.price??0),0),pending=items.some(item=>item.price===null);
    return <div className={styles.orderComposition} aria-label={label}>
        <button type="button" data-dock-press className={styles.costToggle} aria-expanded={expanded} disabled={!items.length} onClick={()=>{onToggle(!expanded,items.length);setExpanded(!expanded);}}>
            <span className={styles.costGroupTitle}><strong>{label} · {items.length}</strong><small>{items.length?(expanded?"Скрыть детали":"Посмотреть детали"):"Не добавлены"}</small></span>
            <span className={styles.costThumbs}>{!expanded&&items.slice(0,2).map(item=><OrderThumb key={item.id} source={item.thumbnail}/>)}</span>
            <b>{pending?"от ":""}{formatK52Money(total)}</b><ChevronDown size={16} aria-hidden="true"/>
        </button>
        {expanded&&<div className={styles.costDetails} data-order-receipt>
            {items.map(item=><div key={item.id} className={styles.costLine} data-order-line>
                <OrderThumb source={item.thumbnail}/><span className={styles.costItemInfo}><strong>{item.name}</strong><small>{[item.location,item.detail].filter(Boolean).join(" · ")}</small></span>
                <b>{item.price===null?"Уточним":formatK52Money(item.price)}</b>
            </div>)}
        </div>}
    </div>;
}
export const formatK52Money=(value:number)=>value.toLocaleString("ru-RU")+" ₽";
export function K52OrderPanel({catalog,fabric,items,localPreview,draftSaved,draftBusy,message,onSave,onRestore,review,onReview,onBack,request,onReceiptToggle}:{
    catalog:K52Catalog;fabric:K52FabricPreview;items:readonly K52CostItem[];localPreview:boolean;draftSaved:boolean;draftBusy:boolean;message:string;
    onSave:()=>void;onRestore:()=>void;review:boolean;onReview:()=>void;onBack:()=>void;request:{intent:K52OrderIntent};onReceiptToggle:(expanded:boolean,count:number)=>void;
}){
    const commentRef=useRef<HTMLTextAreaElement>(null);
    const orderPanelRef=useRef<HTMLElement>(null);
    useLayoutEffect(()=>{
        const panel=orderPanelRef.current,workspace=panel?.closest<HTMLElement>("[data-main-dock]");
        const scroll=panel?.querySelector<HTMLElement>("[data-dock-scroll]"),footer=panel?.querySelector<HTMLElement>("footer");
        const sheetTop=workspace?.querySelector<HTMLElement>("#k52-bottom-sheet > [class*=sheetTop]");
        if(!panel||!workspace||!scroll||!footer||!sheetTop)return;
        // The collapsed summary should fit exactly, even after the customer
        // previously dragged another section to its minimum height.
        function measure(){
            if(!panel!.getClientRects().length||panel!.querySelector("[data-order-receipt]"))return;
            const last=scroll!.lastElementChild;
            if(!last)return;
            const end=last.getBoundingClientRect().bottom-scroll!.getBoundingClientRect().top+scroll!.scrollTop;
            const needed=Math.ceil(sheetTop!.offsetHeight+end+footer!.offsetHeight+14);
            const value=needed+"px";
            if(workspace!.style.getPropertyValue("--order-min-height")!==value)
                workspace!.style.setProperty("--order-min-height",value);
        }
        measure();
        const observer=new ResizeObserver(measure);
        observer.observe(footer);observer.observe(sheetTop);
        for(const child of scroll.children)observer.observe(child);
        return()=>{observer.disconnect();workspace.style.removeProperty("--order-min-height");};
    },[items.length,draftSaved,review,message]);
    useEffect(()=>{
        if(request.intent==="comment"){
            const timer=window.setTimeout(()=>commentRef.current?.scrollIntoView({block:"nearest",behavior:"smooth"}),230);
            return()=>window.clearTimeout(timer);
        }
    },[request]);
    const subtotal=items.reduce((sum,item)=>sum+(item.price??0),0);
    const uncertain=items.some(item=>item.price===null);
    const total=catalog.basePrice===null?null:catalog.basePrice+subtotal;
    const value=(amount:number|null,partial=false)=>amount===null?"Уточняется":(partial?"от ":"")+formatK52Money(amount);
    const size=catalog.fit.selectedSize;
    const productName=catalog.productName||"Изделие";
    const onZip=productName.endsWith(" на молнии");
    const colorName=fabricColors.find(c=>c.color===fabric.color)?.name;
    const prints=items.filter(item=>item.kind==="print"),decor=items.filter(item=>item.kind==="decor");
    const count=items.length+1;
    const countLabel=count===1?"1 позиция":count<5?count+" позиции":count+" позиций";
    return <section ref={orderPanelRef} className={styles.orderPanel} aria-label="Ваш заказ" data-order-panel>
        <div className={styles.orderScroll} data-dock-scroll>
            <header className={styles.orderHeading}><h2>{review?"Проверка заказа":"Комплектация"}</h2>
                {!review&&draftSaved?<button type="button" data-dock-press className={styles.restoreDraft} disabled={draftBusy} onClick={onRestore}>Открыть черновик</button>:<span className={styles.orderCount}>{countLabel}</span>}
            </header>
            <div className={styles.orderProduct}>
                <div><h3>{onZip?productName.slice(0,-" на молнии".length):productName}</h3><span>{[onZip?"На молнии":undefined,size?"Размер "+size:undefined,colorName].filter(Boolean).join(" · ")}</span></div>
                <b>{value(catalog.basePrice)}</b>
            </div>
            <OrderCostGroup label="Принты" items={prints} onToggle={onReceiptToggle}/>
            {decor.length>0&&<OrderCostGroup label="Декор" items={decor} onToggle={onReceiptToggle}/>}
            <label className={styles.commentLabel}><span><span className={styles.commentTitle}><MessageSquare size={15} strokeWidth={1.7}/>Комментарий к заказу</span><small>необязательно</small></span>
                <textarea ref={commentRef} aria-label="Комментарий к заказу" placeholder="Например, пожелания по пошиву" maxLength={300} rows={2} value={catalog.comment} readOnly={review} onChange={event=>catalog.onComment(event.target.value)}/>
            </label>
            {review&&<div className={styles.orderReviewNote}><Check size={18}/><span>Комплектация готова к проверке. В предварительной версии заказ не отправляется и деньги не списываются.</span></div>}
            {message&&<p className={styles.orderMessage} role="status">{message}</p>}
        </div>
        <footer className={styles.orderFooter}>
            <div className={styles.costTotal}><span>Итого</span><strong>{value(total,uncertain)}</strong></div>
            {uncertain&&<p className={styles.orderMessage}>Стоимость некоторых элементов ещё уточняется.</p>}
            {review?<button type="button" data-dock-press className={styles.orderPrimary} onClick={onBack}>Вернуться к заказу</button>:<div className={styles.orderActions}>
                <button type="button" data-dock-press className={styles.orderDraft} disabled={draftBusy} onClick={onSave}>{draftBusy?<LoaderCircle size={17} className={styles.draftSpinner}/>:<Bookmark size={17}/>}<span>В черновик</span></button>
                <button type="button" data-dock-press className={styles.orderPrimary} disabled={!size||total===null||uncertain||draftBusy} onClick={onReview}><span>К оформлению</span><ArrowRight size={18}/></button>
            </div>}
            <p className={styles.orderDisclaimer}>{localPreview?"Локальный предпросмотр · без списания":"Предварительный расчёт"}</p>
        </footer>
    </section>;
}
const fabricColors = [
    { color: null, name: "Чёрный" },
    { color: "#555753", name: "Графит" },
    { color: "#a29282", name: "Песочный" },
    { color: "#e4ded1", name: "Молочный" },
] as const;

const finishes = [
    ["base", "Базовая"], ["wash", "Варка"], ["brushed", "Ворс"], ["vintage", "Винтаж"],
] as const;

export function K52FabricPanel({ fabric, onChange }: { fabric: K52FabricPreview; onChange: (fabric: K52FabricPreview) => void }) {
    return <section className={styles.fabricPanel} data-dock-scroll aria-label="Ткань">
        <div className={styles.fabricHeading}><h2>Обработка ткани</h2><span>Демообразцы</span></div>
        <div className={styles.fabricCards} role="group" aria-label="Обработка ткани">
            {finishes.map(([finish, name]) => <button key={finish} type="button" aria-pressed={fabric.finish === finish}
                onClick={() => onChange({ ...fabric, finish })}>
                <span aria-hidden="true">{fabric.finish === finish && <Check size={16} strokeWidth={3} />}</span>{name}
            </button>)}
        </div>
        <h3>Плотность, г/м²</h3>
        <div className={styles.fabricButtons} role="group" aria-label="Плотность, г/м²">
            {([320, 400, 460] as const).map(weight => <button key={weight} type="button" aria-pressed={fabric.weight === weight}
                onClick={() => onChange({ ...fabric, weight })}>{weight}</button>)}
        </div>
        <h3>Состав</h3>
        <div className={styles.fabricButtons} role="group" aria-label="Состав">
            {([100, 80] as const).map(cotton => <button key={cotton} type="button" aria-pressed={fabric.cotton === cotton}
                onClick={() => onChange({ ...fabric, cotton })}>{cotton === 100 ? "100% хлопок" : "80% хлопок · 20% ПЭ"}</button>)}
        </div>
        <div className={styles.fabricRow}>
            <h3>Цвет</h3>
            <div className={styles.swatches} role="group" aria-label="Цвет">
                {fabricColors.map(({ color, name }) => <button key={name} type="button" aria-label={name} title={name}
                    aria-pressed={fabric.color === color} onClick={() => onChange({ ...fabric, color })}>
                    <span style={{ backgroundColor: color ?? "#252524" }} />
                </button>)}
            </div>
        </div>
        <div className={styles.fabricRow}>
            <h3>Фактура</h3>
            <div className={styles.fabricButtons} role="group" aria-label="Фактура">
                {[1, 0].map(relief => <button key={relief} type="button" aria-pressed={fabric.relief === relief}
                    onClick={() => onChange({ ...fabric, relief })}>{relief ? "Футер" : "Гладкая"}</button>)}
            </div>
        </div>
        <p>ПЭ — полиэстер. Выбор ткани не входит в заказ.</p>
    </section>;
}
