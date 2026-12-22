"use client";

import { Camera, Download } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { checkoutRequest } from "@/lib/api";
import type { PhotoStudio, PhotoSide } from "@/lib/partner-release";
import { PartnerSheet } from "./partner-ui";
import styles from "./item-release.module.css";

export function CardPhotoStudio({item,revision,side,initial,published,visible}:{
  item:string;revision:string;side:PhotoSide;initial:PhotoStudio;published:boolean;visible:boolean;
}) {
  const [studio,setStudio] = useState(initial);
  const [imageError,setImageError] = useState<string>();
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  useEffect(() => { setStudio(initial); }, [initial]);
  useEffect(() => { setError(""); }, [side]);
  const latest = studio.latest[side];
  const selected = studio.selected[side];
  const pending = latest?.state==="pending";
  const ready = latest?.state==="ready" ? latest.id : undefined;
  const title = "Фото для карточки · "+(side==="front" ? "спереди" : "сзади");

  const run = useCallback(async (action:"generate"|"check"|"select"|"hide")=>{
    setBusy(true);
    setError("");
    try {
      const id = action==="hide" ? selected : latest?.id ?? null;
      setStudio(await checkoutRequest<PhotoStudio>("design/photo",{action,item,revision,side,id}));
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  },[item,revision,side,latest?.id,selected]);

  useEffect(()=>{
    if (!pending || busy || error || !studio.enabled) return;
    const timer = setTimeout(()=>void run("check"),5000);
    return ()=>clearTimeout(timer);
  },[pending,busy,error,studio,run]);

  if (!visible || (!studio.enabled && !ready && !selected)) return null;
  return <>
    <Button className="mt-2 h-auto min-h-12 w-full justify-start gap-3 py-2" variant="outline" onClick={()=>setOpen(true)}>
      {ready && imageError !== ready ? <img className="h-14 w-11 rounded-md object-cover" alt=""
        onError={() => setImageError(ready)} src={"/api/design/photo/"+ready}/> : <Camera/>}
      <span className="grid gap-1 text-left whitespace-normal" aria-live="polite">
        <b>{pending ? "Готовим фото…" : ready ? "Фото готово" : "Фото для карточки"}</b>
        <span className="text-sm font-normal">{side === "front" ? "Спереди" : "Сзади"} · {ready
          ? latest?.selected ? "Добавлено в карточку" : "Посмотреть и добавить"
          : pending ? "Проверить статус" : "Открыть генератор"}</span>
      </span>
    </Button>
    <PartnerSheet desktopCentered title={open ? title : null} onClose={()=>setOpen(false)}>
      {ready && <>
        <img className="mx-auto max-h-[42dvh] rounded-xl object-contain" src={"/api/design/photo/"+ready} alt={title}
          onLoad={() => setImageError(undefined)} onError={() => setImageError(ready)}/>
        {imageError === ready && <p role="alert">Фото создано, но не загрузилось. Попробуйте скачать его или обновить страницу.</p>}
        <p>Проверь надписи и расположение украшений. ИИ может изменить детали.</p>
        <Button variant="outline" render={<a href={"/api/design/photo/"+ready} download={side+".webp"}/>}>
          <Download/>Скачать фото
        </Button>
        {!latest?.selected && <Button className={styles.orange+" w-full"} disabled={busy} onClick={()=>run("select")}>
          {selected ? "Заменить фото в карточке" : "Добавить в карточку"}
        </Button>}
      </>}
      {selected && <div className="flex items-center gap-3">
        {selected!==ready && <img className="w-14 rounded-lg" src={"/api/design/photo/"+selected} alt="Текущее фото"/>}
        <p>{published ? "Фото видно покупателям." : "Фото появится в карточке после публикации."}</p>
        <Button variant="outline" disabled={busy} onClick={()=>run("hide")}>Убрать</Button>
      </div>}
      {error && <p role="alert">{error}</p>}
      {latest?.state==="failed" && <p role="alert">Не удалось создать фото. Попробуй позже.</p>}
      {latest?.state==="retry" && <p>Сервис не подтвердил запуск. Можно повторить запрос.</p>}
      {pending && studio.enabled && <Button disabled={busy} variant="outline" onClick={()=>run("check")}>Проверить статус</Button>}
      {pending && !error && studio.enabled && <p role="status">Готовим снимок. Можно закрыть окно и вернуться позже.</p>}
      {!pending && studio.enabled && <>
        <p>Отправим вид «На модели» в NexusAPI для генерации студийного фото. Покупатели увидят его только после добавления в карточку опубликованной вещи.</p>
        <Button className="w-full" variant={ready ? "outline" : "default"} disabled={busy} onClick={()=>run("generate")}>
          {busy ? "Подожди…" : latest?.state==="retry" ? "Повторить запрос" : ready ? "Создать новое фото" : "Сгенерировать фото"}
        </Button>
      </>}
    </PartnerSheet>
  </>;
}
