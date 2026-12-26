"use client";

import { Check, Circle, ClipboardCheck, Copy, LockKeyhole, Package, Pencil, RotateCw, Truck } from "lucide-react";
import { ProductLink } from "@/components/storefront/product-link";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PersonalizedPreview } from "@/components/commerce/personalized-preview";
import { SettingsPanel, SettingsPopup } from "@/components/customer/settings-popup";
import storefrontStyles from "@/components/storefront/storefront.module.css";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, checkoutRequest } from "@/lib/api";
import { startSample } from "@/lib/cart";
import { routes, type PartnerDashboard } from "@/lib/contracts";
import type { PartnerRelease, ReleaseAction } from "@/lib/partner-release";
import { formatMoney } from "@/lib/utils";
import { CabinetShell } from "./cabinet-shell";
import cabinetStyles from "./cabinet.module.css";
import { CardPhotoStudio } from "./card-photo-studio";
import { PartnerSheet } from "./partner-ui";
import styles from "./item-release.module.css";

const itemAction = `${cabinetStyles.orangeAction} ${styles.orange}`;
const paymentDescriptions = {
  held: "Сумма за образец зарезервирована. Спишем деньги после подтверждения производства.",
  capturing: "Производство подтверждено. Ждём подтверждения списания от ЮKassa.",
  releasing: "ЮKassa снимает блокировку суммы на карте.",
  attention: "Платёж на сверке. Повторно платить не нужно.",
};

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
  const renameTrigger = useRef<HTMLButtonElement>(null);
  const renameHeading = useRef<HTMLHeadingElement>(null);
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

  if (!release || !data) return <CabinetShell externalRoute title="Карточка вещи" back={{href:routes.partner,label:"К изделиям"}} loading={error ? undefined : "standalone"}>
    {error ? <><p role="alert">{error}</p><Link href={routes.partnerLogin}>Войти в кабинет</Link></> : <Skeleton className="h-96 w-full" />}
  </CabinetShell>;

  const {product,sample,profileComplete,published,revision} = release;
  const needsPayment = sample?.stage === "awaiting_payment" && !sample.paymentState;
  const approved = sample?.decision==="approved";
  const changes = sample?.decision==="changes";
  const delivered = sample?.stage==="delivered";
  const state = published ? "Приём заказов открыт" : changes ? "Правки" : approved ? "Согласовано" : delivered ? "Подтверждение" : sample ? "Образец заказан" : "Черновик";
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
        sampleItemId:id, name:"Образец · "+product.name,price:release.samplePrice ?? product.price,image:product.image,color:product.color,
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
    <li>{profileComplete ? <Check/> : <Circle/>}{profileComplete ? "Партнёрство оформлено" : (
      <Button className={itemAction} render={<Link href={routes.partnerGuestRegistration} />}>
        Заполнить данные партнёра
      </Button>
    )}</li>
  </ul>;
  return <CabinetShell externalRoute title={product.name} hideTitle back={{href:routes.partner,label:"К изделиям"}} section="products" data={data}>
    <div className={styles.layout}>
      <section>
        <div className={styles.title}>
          <h2>{product.name}</h2>
          {!published && <Button ref={renameTrigger} variant="ghost" size="icon" aria-label="Изменить название" aria-haspopup="dialog"
            onClick={()=>{setError("");setValue(product.name);setSheet("rename");}}><Pencil size={15}/></Button>}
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
        {release.studio && <CardPhotoStudio key={revision} item={id} revision={revision}
          side={side} initial={release.studio} published={published} visible={!issue} />}
        <dl className={styles.row}>
          <div><dt>Размер образца</dt><dd>{product.defaultSize}</dd></div>
          <div><dt>Цена вещи</dt><dd>{formatMoney(product.price)}</dd></div>
        </dl>
      </section>
      <section className={styles.workflow}>
        {published ? <>
          <div className={styles.card} data-tone="dark">
            <h3><ClipboardCheck/>Приём заказов открыт</h3>
            <Button className={itemAction} onClick={copyLink}><Copy/>{copy || "Скопировать ссылку"}</Button>
            {fallback && <Input readOnly value={fallback} onFocus={e=>e.target.select()}/>}
            <Button variant="secondary" render={<ProductLink href={routes.product(product.slug)}/>}>Страница покупателя</Button>
          </div>
          <dl className={styles.row}><div><dt>Просмотры</dt><dd>{visits}</dd></div><div><dt>Заказы</dt><dd>{data.paidOrderCounts.byItem[id] ?? 0}</dd></div></dl>
          {sample && <Button variant="outline" render={<Link href={routes.order(sample.orderId)}/>}>
            {needsPayment ? "Оплатить образец" : "Заказ образца"}</Button>}
          <Button variant="outline" render={<Link href={routes.partnerItemAnalytics(id)}/>}>Подробная статистика</Button>
        </> : <>
          {checklist}
          {!changes && <Button className={itemAction} disabled={busy || !profileComplete || Boolean(issue)}
            onClick={()=>setSheet("publish")}>Опубликовать вещь</Button>}
          <div className={styles.card} data-tone={delivered && !changes ? "dark" : !sample ? "orange" : "muted"}>
            {!sample ? <>
              <h3><Package/>Образец по желанию</h3>
              <p>Можно сразу опубликовать вещь или сначала проверить посадку и качество печати. Доставка оплачивается отдельно.</p>
              {release.settings && <p>Цена образца со скидкой 10% · {formatMoney(release.samplePrice!)}</p>}
              {issue && <p role="alert">{issue}</p>}
              {release.notes.map((note,index)=><p key={index}>{note}</p>)}
              <Button className={itemAction} disabled={Boolean(issue || preview.busy || preview.error)}
                aria-busy={!issue && preview.busy} onClick={orderSample}>Заказать образец</Button>
            </> : changes ? <>
              <h3>Нужны правки</h3><p>{sample.comment}</p>
              <p>Запрос передан в поддержку. После исправления макета можно публиковать без повторного заказа.</p>
              <Button variant="outline" render={<Link href={routes.customerProfile("support")}/>}>Мои обращения</Button>
            </> : approved ? <>
              <h3><ClipboardCheck/>Образец утверждён</h3>
            </> : delivered ? <>
              <h3><Package/>Образец получен</h3><p>Проверь посадку, оттенок и расположение всех деталей.</p>
              <Button className={itemAction} disabled={busy} onClick={()=>submit({action:"approve",revision})}>Утвердить образец</Button>
              <Button variant="secondary" onClick={()=>{setValue("");setSheet("changes");}}>Запросить правки</Button>
            </> : <>
              <h3><Truck/>{sample.stage === "awaiting_payment" && !needsPayment ? "Заказ образца" : descriptions[sample.stage]}</h3>
              {sample.paymentState && <p role="status">{paymentDescriptions[sample.paymentState]}</p>}
              {sample.trackingNumber && <p>Трек {sample.trackingNumber}</p>}
              {sample.plannedShipAt && !sample.trackingNumber && <p>Отправка {new Date(sample.plannedShipAt).toLocaleDateString("ru-RU")}</p>}
              <Button variant="outline" render={<Link href={routes.order(sample.orderId)}/>}>{needsPayment?"Перейти к оплате":sample.paymentState?"Открыть заказ":"Отследить"}</Button>
            </>}
          </div>
          {edit}
          {sample && <small>Образец относится к этой версии макета. Заказ сохранится и после изменений.</small>}
          {release.earlier && <Link className={styles.history} href={routes.order(release.earlier)}>Образец прошлой версии</Link>}

          <p className={styles.lock}><LockKeyhole size={15}/>Публичная ссылка появится после публикации</p>
        </>}
        {error && !sheet && <p role="alert">{error}</p>}
      </section>
    </div>
    <Drawer open={sheet==="rename"} onOpenChange={(open, details)=>{
      if (busy) details.cancel();
      else if (!open) {setSheet(undefined);setError("");}
    }}>
      <SettingsPopup initialFocus={renameHeading} finalFocus={renameTrigger}>
        <SettingsPanel title="Изменить название" heading={renameHeading}>
          <form className={storefrontStyles.aboutAuthForm} onSubmit={event=>{
            event.preventDefault();
            if (value.trim()) void submit({action:"rename",name:value.trim(),revision});
          }}>
            <label className={storefrontStyles.aboutAuthField} data-code="false">
              <span className={storefrontStyles.aboutAuthFieldLabel}>Название вещи</span>
              <Input nativeInput unstyled className={storefrontStyles.aboutAuthEmailInput}
                value={value} onChange={event=>setValue(event.target.value)} maxLength={80} required disabled={busy}/>
            </label>
            {error && <p className={storefrontStyles.aboutAuthError} role="alert">{error}</p>}
            <Button className={storefrontStyles.aboutAuthSubmit} type="submit" disabled={!value.trim()} loading={busy}>Сохранить</Button>
            <Button variant="ghost" disabled={busy} onClick={()=>{setSheet(undefined);setError("");}}>Отмена</Button>
          </form>
        </SettingsPanel>
      </SettingsPopup>
    </Drawer>
    <PartnerSheet desktopCentered title={sheet==="publish"?"Опубликовать вещь?":sheet==="changes"?"Что передать поддержке?":null} onClose={()=>setSheet(undefined)}>
      {sheet==="publish" ? <p>Покупатели смогут открыть вещь по ссылке. Изменить название или дизайн после публикации будет нельзя.</p> :
        <Input aria-label="Комментарий к правкам" value={value} onChange={e=>setValue(e.target.value)} maxLength={1000}/>}
      {error && <p role="alert">{error}</p>}
      <Button className={itemAction} disabled={busy || (sheet!=="publish" && !value.trim())}
        onClick={()=>submit(sheet==="publish"?{action:"publish",revision}:{action:"changes",comment:value,revision})}>
        {sheet==="publish"?"Подтвердить публикацию":"Сохранить"}
      </Button>
    </PartnerSheet>
  </CabinetShell>;
}
