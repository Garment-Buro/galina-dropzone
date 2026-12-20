"use client";

import { useEffect,useRef,useState } from "react";
import type { QaPrepayView } from "@/lib/production/qa-prepay-types";

export function QaK52PrepayPage({id}:{id:string}) {
  const [data,setData]=useState<QaPrepayView>();
  const [busy,setBusy]=useState(false);
  const [checked,setChecked]=useState(false);
  const [reason,setReason]=useState("");
  const [error,setError]=useState("");
  const key=useRef<{payload:string;id:string}|null>(null);
  const locked=useRef(false);
  const api=`/api/production/qa-k52-prepay/${id}?station=tech`;

  useEffect(()=>{
    const controller=new AbortController();
    fetch(api,{signal:controller.signal,cache:"no-store"}).then(async response=>{
      const result=await response.json();
      if(!response.ok) throw new Error(result.error);
      if(!controller.signal.aborted) setData(result);
    }).catch(cause=>{if(!controller.signal.aborted)setError(String(cause.message ?? cause));});
    return ()=>controller.abort();
  },[api]);

  async function submit(decision:"approve"|"return") {
    if(!data || locked.current || data.decision || data.state!=="awaiting-demo-payment" ||
        (decision==="approve" ? !checked : !reason.trim())) return;
    locked.current=true;
    setBusy(true);
    setError("");
    try {
      const body=JSON.stringify({binding:data.manifest.binding,decision,
        ...(decision==="approve" ? {checked:true} : {reason:reason.trim()})});
      if(key.current?.payload!==body) key.current={payload:body,id:crypto.randomUUID()};
      const response=await fetch(api,{method:"POST",body,headers:{"Content-Type":"application/json","Idempotency-Key":key.current.id}});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error);
      setData(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Проверка не сохранилась."); }
    finally { locked.current=false; setBusy(false); }
  }

  return <main className="mx-auto max-w-2xl p-5 space-y-4">
    <h1 className="text-xl font-semibold">Проверка К52 до учебной оплаты</h1>
    <p>Без списания денег и выпуска в цех. Решение относится только к зафиксированному заказу.</p>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Открываем учебный пакет…</p>}
    {data && <section className="dz-panel p-4 space-y-3" aria-label="Зафиксированный пакет К52">
      <dl>
        <dt>Заказ</dt><dd className="break-all">{data.manifest.orderId}</dd>
        <dt>Редакция</dt><dd className="break-all">{data.manifest.revision}</dd>
        <dt>Хэш пакета</dt><dd className="break-all"><code>{data.manifest.binding}</code></dd>
        <dt>Размер и сумма в учебном заказе</dt><dd>{data.manifest.size} · {data.manifest.amountRub} ₽</dd>
        <dt>Мерки заказа, мм</dt><dd>Корпус {data.manifest.dimensions.lengthMm} · ширина {data.manifest.dimensions.widthMm} · рукав {data.manifest.dimensions.sleeveMm}
          {data.manifest.dimensions.bicepMm ? " · ширина рукава QA " + data.manifest.dimensions.bicepMm : ""}
          {data.manifest.dimensions.hemMm ? " · ширина низа QA " + data.manifest.dimensions.hemMm : ""}</dd>
      </dl>
      <ul className="space-y-2 underline">
        <li><a href={api+"&artifact=dxf"} download>Скачать зафиксированный DXF · не для раскроя</a></li>
        {data.manifest.picture && <li><a href={api+"&artifact=pattern-2d"} download>Скачать зафиксированную 2D-схему SVG</a></li>}
        {data.manifest.print && <li><a href={api+"&artifact=print"} download>Скачать зафиксированный учебный принт SVG</a></li>}
      </ul>
      <p role="status">{data.state==="expired" ? "Срок учебной оплаты истёк. Нужен новый заказ." :
        data.state==="paid-demo" ? "Учебная оплата уже подтверждена." :
        data.state==="cancelled" ? "Учебный заказ закрыт." :
        data.decision?.decision==="approve" ? "Редакция проверена. Доступна только учебная оплата." :
        data.decision?.decision==="return" ? "Возвращено: "+data.decision.reason :
        "Учебная оплата ждёт проверки технолога."}</p>
      {!data.decision && data.state==="awaiting-demo-payment" && <div className="grid gap-3">
        <label><input type="checkbox" checked={checked} disabled={busy} onChange={event=>setChecked(event.target.checked)} /> Файлы и редакция заказа сверены</label>
        <button type="button" className="border rounded p-2 disabled:opacity-50" disabled={busy||!checked} onClick={()=>void submit("approve")}>Разрешить учебную оплату</button>
        <label className="grid">Причина возврата
          <textarea className="border rounded p-2" maxLength={500} value={reason} disabled={busy} onChange={event=>setReason(event.target.value)} />
        </label>
        <button type="button" className="border rounded p-2 disabled:opacity-50" disabled={busy||!reason.trim()} onClick={()=>void submit("return")}>Вернуть на доработку</button>
      </div>}
    </section>}
  </main>;
}

