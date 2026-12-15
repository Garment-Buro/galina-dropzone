"use client";

import { Check, Circle, ClipboardCheck, Copy, LockKeyhole, Package, Pencil, RotateCw, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PersonalizedPreview } from "@/components/commerce/personalized-preview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, checkoutRequest } from "@/lib/api";
import { startSample } from "@/lib/cart";
import { routes, type PartnerDashboard } from "@/lib/contracts";
import type { PartnerRelease, ReleaseAction } from "@/lib/partner-release";
import { formatMoney } from "@/lib/utils";
import { CabinetShell } from "./cabinet-shell";
import { PartnerSheet } from "./partner-ui";
import styles from "./item-release.module.css";

const descriptions = {
  awaiting_payment:"Образец ждёт оплаты",confirmed:"Заказ образца принят",in_production:"Образец в производстве",
  shipped:"Образец в пути",delivered:"Образец получен",cancelled:"Заказ отменён",
};

export function PartnerItemRelease({id}:{id:string}) {
  const router = useRouter();
  const url = "partner/items/"+encodeURIComponent(id);
  const [data,setData] = useState<PartnerDashboard>();
  const [release,setRelease] = useState<PartnerRelease>();
  const [error,setError] = useState("");
  const [sheet,setSheet] = useState<"rename"|"changes"|"publish">();
  const [value,setValue] = useState("");
  const [busy,setBusy] = useState(false);
  const [look,setLook] = useState(false);
  const [side,setSide] = useState<"front"|"back">("front");
  const [preview,setPreview] = useState<{busy:boolean;error?:string}>({busy:false});
  const [copy,setCopy] = useState("");
  const [fallback,setFallback] = useState("");
  useEffect(()=>{
    let active = true;
    const load = ()=>Promise.all([api.dashboard(),checkoutRequest<PartnerRelease>(url)]).then(([dashboard,result])=>{
      if (!active) return;
      setData(dashboard); setRelease(result); setSide(result.product.coverSide ?? "front"); setError("");
    }).catch(err=>{ if (active) setError(err.message); });
    void load();
    window.addEventListener("pageshow",load);
    return ()=>{active=false;window.removeEventListener("pageshow",load);};
  },[url]);

  if (!release || !data) return <CabinetShell externalRoute title="Карточка вещи" back={{href:routes.partner,label:"К товарам"}} loading={error ? undefined : "standalone"}>
    {error ? <><p role="alert">{error}</p><Link href={routes.partnerLogin}>Войти в кабинет</Link></> : <Skeleton className="h-96 w-full" />}
  </CabinetShell>;

  const {product,sample,profileComplete,published,revision} = release;
  const approved = sample?.decision==="approved";
  const changes = sample?.decision==="changes";
  const delivered = sample?.stage==="delivered";
  const state = published ? "В продаже" : changes ? "Правки" : approved ? "Согласовано" : delivered ? "Подтверждение" : sample ? "Образец заказан" : "Черновик";
  const visits = data.analytics.filter(row=>row.itemId===id).reduce((total,row)=>total+row.visits,0);
  const issue = release.issue;
  const submit = async (input:ReleaseAction)=>{
    if (busy) return;
    try {
      setBusy(true);setError("");
      setRelease(await checkoutRequest<PartnerRelease>(url,input));
      setSheet(undefined);
    } catch (reason) {setError((reason as Error).message);} finally { setBusy(false); }
  };
  const orderSample = ()=>{
    try {
      router.push(startSample(release.sampleSelection,{
        name:"Образец · "+product.name,price:release.samplePrice ?? product.price,image:product.image,color:product.color,
        inscription:product.textFields?.map(field=>field.example).join(" · ") || product.inscription,
      }));
    } catch { setError("Не удалось открыть корзину образца. Разреши хранение данных сайта."); }
  };
  const copyLink = async ()=>{
    const href = new URL(routes.product(product.slug),location.href).href;
    try { await navigator.clipboard.writeText(href);setCopy("Ссылка скопирована"); }
    catch {setFallback(href);}
  };
  const edit = <Button render={<Link href={routes.editItem(id)} />} variant="outline"><Pencil size={15}/>Изменить дизайн</Button>;
  const checklist = <ul className={styles.checks}>
    <li>{profileComplete ? <Check/> : <Circle/>}{profileComplete ? "Партнёрство оформлено" : <Link href={routes.partnerGuestRegistration}>Заполнить данные партнёра</Link>}</li>
    <li>{approved ? <Check/> : <Circle/>}Образец утверждён</li>
  </ul>;
  return <CabinetShell externalRoute title={product.name} hideTitle back={{href:routes.partner,label:"К товарам"}} section="products" data={data}>
    <div className={styles.layout}>
      <section>
        <div className={styles.title}>
          <h2>{product.name}</h2>
          {!published && <Button variant="ghost" size="icon" aria-label="Изменить название" onClick={()=>{setValue(product.name);setSheet("rename");}}><Pencil size={15}/></Button>}
          <span data-state={published || approved ? "done" : sample ? "active" : undefined}>{state}</span>
        </div>
        <div className={styles.photo} data-look={look}>
          {product.constructorDesignId && !issue ? <PersonalizedPreview fields={{}} size={product.defaultSize!} side={side} look={look}
            product={product} onStateChange={setPreview}/> : <img alt={product.name} src={product.image.replace(/\/(front|back)$/,"/"+side)}/>}
          {product.constructorDesignId && <div>
            <Button variant="secondary" onClick={()=>setSide(side==="front"?"back":"front")}><RotateCw/>{side==="front"?"Сзади":"Спереди"}</Button>
            {!issue && /garment-buro-[678]$/.test(product.modelId) && <Button variant="secondary" onClick={()=>setLook(!look)}>{look?"На плоскости":"На модели"}</Button>}
          </div>}
        </div>
        {preview.error && <p role="alert">{preview.error}</p>}
        <dl className={styles.row}>
          <div><dt>Размер образца</dt><dd>{product.defaultSize}</dd></div>
          <div><dt>Цена вещи</dt><dd>{formatMoney(product.price)}</dd></div>
        </dl>
      </section>
      <section className={styles.workflow}>
        {published ? <>
          <div className={styles.card} data-tone="dark">
            <h3><ClipboardCheck/>Продажи открыты</h3>
            <Button className={styles.orange} onClick={copyLink}><Copy/>{copy || "Скопировать ссылку"}</Button>
            {fallback && <Input readOnly value={fallback} onFocus={e=>e.target.select()}/>}
            <Button variant="secondary" render={<Link href={routes.product(product.slug)}/>}>Страница покупателя</Button>
          </div>
          <dl className={styles.row}><div><dt>Просмотры</dt><dd>{visits}</dd></div><div><dt>Продажи</dt><dd>{data.paidOrderCounts.byItem[id] ?? 0}</dd></div></dl>
          <Button variant="outline" render={<Link href={routes.partnerItemAnalytics(id)}/>}>Подробная статистика</Button>
        </> : <>
          {approved && checklist}
          <div className={styles.card} data-tone={delivered && !changes ? "dark" : !sample ? "orange" : "muted"}>
            {!sample ? <>
              <h3><Package/>Закажи образец</h3>
              <p>Проверь посадку и качество нанесения до публикации. Доставка рассчитывается отдельно.</p>
              {issue && <p role="alert">{issue}</p>}
              {release.notes.map((note,index)=><p key={index}>{note}</p>)}
              <Button className={styles.orange} disabled={Boolean(issue || preview.busy || preview.error)} onClick={orderSample}>Заказать образец · {formatMoney(release.samplePrice ?? product.price)}</Button>
            </> : changes ? <>
              <h3>Нужны правки</h3><p>{sample.comment}</p>
              <p>Запрос передан в поддержку. Для публикации исправленного дизайна понадобится новый образец.</p>
              <Button variant="outline" render={<Link href={routes.customerProfile("support")}/>}>Мои обращения</Button>
            </> : approved ? <>
              <h3><ClipboardCheck/>Образец утверждён</h3>
              <Button className={styles.orange} disabled={!profileComplete} onClick={()=>setSheet("publish")}>Опубликовать вещь</Button>
            </> : delivered ? <>
              <h3><Package/>Образец получен</h3><p>Проверь посадку, оттенок и расположение всех деталей.</p>
              <Button className={styles.orange} disabled={busy} onClick={()=>submit({action:"approve",revision})}>Утвердить образец</Button>
              <Button variant="secondary" onClick={()=>{setValue("");setSheet("changes");}}>Запросить правки</Button>
            </> : <>
              <h3><Truck/>{descriptions[sample.stage]}</h3>
              {sample.trackingNumber && <p>Трек {sample.trackingNumber}</p>}
              {sample.plannedShipAt && !sample.trackingNumber && <p>Отправка {new Date(sample.plannedShipAt).toLocaleDateString("ru-RU")}</p>}
              <Button variant="outline" render={<Link href={sample.stage==="awaiting_payment"?routes.order(sample.orderId):routes.customerOrder(sample.orderId)}/>}>{sample.stage==="awaiting_payment"?"Перейти к оплате":"Отследить"}</Button>
            </>}
          </div>
          {edit}
          {sample && <small>После изменения макета понадобится новый образец. Текущий заказ останется в кабинете.</small>}
          {release.earlier && <Link className={styles.history} href={routes.customerOrder(release.earlier)}>Образец прошлой версии</Link>}
          {!approved && checklist}
          <p className={styles.lock}><LockKeyhole size={15}/>Публичная ссылка появится после публикации</p>
        </>}
        {error && !sheet && <p role="alert">{error}</p>}
      </section>
    </div>
    <PartnerSheet desktopCentered title={sheet==="publish"?"Опубликовать вещь?":sheet==="rename"?"Название вещи":sheet==="changes"?"Что передать поддержке?":null} onClose={()=>setSheet(undefined)}>
      {sheet==="publish" ? <p>Покупатели смогут открыть вещь по ссылке. Изменить название или дизайн после публикации будет нельзя.</p> :
        <Input aria-label={sheet==="rename"?"Название вещи":"Комментарий к правкам"} value={value} onChange={e=>setValue(e.target.value)} maxLength={sheet==="rename"?80:1000}/>}
      {error && <p role="alert">{error}</p>}
      <Button className={styles.orange} disabled={busy || (sheet!=="publish" && !value.trim())}
        onClick={()=>submit(sheet==="publish"?{action:"publish",revision}:sheet==="changes"?{action:"changes",comment:value,revision}:{action:"rename",name:value,revision})}>
        {sheet==="publish"?"Подтвердить публикацию":"Сохранить"}
      </Button>
    </PartnerSheet>
  </CabinetShell>;
}
