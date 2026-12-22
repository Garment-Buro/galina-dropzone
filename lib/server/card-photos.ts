import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import { database } from "./db";
import { prepareRender, resolveRender } from "./design-previews";
import { RequestError } from "./errors";
import { readPhoto, startPhoto } from "./nexus-photo";
import { getRelease } from "./partner-release";
import { photoStudio, reservePhoto, selectPhoto } from "./photo-store";

const input = z.strictObject({
  item:z.string().min(1).max(100),revision:z.uuid(),side:z.enum(["front","back"]),
  action:z.enum(["generate","check","select","hide"]),id:z.uuid().nullable(),
});

// Keep collecting the result after the partner leaves the page. A later check
// can resume from SQLite if the Next process stops before the file arrives.
const collecting = new Set<string>();

async function collect(key:string,id:string,task:string,background:boolean) {
  if (collecting.has(id)) return;
  collecting.add(id);
  try {
    const until = Date.now()+10*60_000;
    do {
      if (background) await wait(5000);
      const image = await readPhoto(key,task);
      if (image==="pending") continue;
      if (image==="failed") database().prepare("UPDATE card_photos SET failed=1 WHERE id=?").run(id);
      else database().prepare("UPDATE card_photos SET image=? WHERE id=? AND image IS NULL").run(image,id);
      return;
    } while (background && Date.now()<until);
  } finally {
    collecting.delete(id);
  }
}

export async function cardPhotoAction(owner:string,body:unknown,after?:(callback:()=>Promise<void>)=>void) {
  const data = input.safeParse(body).data;
  if (!data) throw new RequestError("Проверь параметры фото.");
  const {item,revision,side,action,id} = data;
  const {product,issue} = getRelease(owner,item,false);
  if (!/^garment-buro-[678]$/.test(product.modelId) || product.constructorDesignId!==revision)
    throw new RequestError("Макет изменился. Обнови страницу.",409);
  if (action==="select" || action==="hide") {
    if (!id) throw new RequestError("Выбери фото.");
    selectPhoto(revision,side,id,action==="select");
    return photoStudio(revision);
  }

  const key = process.env.NEXUSAPI_API_KEY?.trim();
  if (!key) throw new RequestError("Генерация временно недоступна.",503);
  const db = database();
  if (action==="generate") {
    if (issue) throw new RequestError(issue,409);
    const job = reservePhoto(owner,revision,side,id);
    if (!job) return photoStudio(revision);
    let sending = false;
    let task:string;
    try {
      const render = prepareRender(product,product.defaultSize!,{},true);
      const reference = await resolveRender(render.id,side,true,owner);
      sending = true;
      task = await startPhoto(key,job,side,reference);
      db.prepare("UPDATE card_photos SET task=?, failed=0 WHERE id=?").run(task,job);
    } catch (error) {
      if (!sending || error instanceof RequestError)
        db.prepare("UPDATE card_photos SET failed=1 WHERE id=? AND task IS NULL").run(job);
      // Timeouts keep the same job and Idempotency-Key for a safe retry.
      return photoStudio(revision);
    }
    after?.(()=>collect(key,job,task,true).catch(()=>{
      console.warn("Card photo collection interrupted",job);
    }));
  } else if (id) {
    const studio = photoStudio(revision);
    const latest = studio.latest[side];
    if (latest?.id!==id || latest.state!=="pending") return studio;
    const row = db.prepare("SELECT task FROM card_photos WHERE id=?").get(id);
    if (row?.task) {
      await collect(key,id,String(row.task),false).catch(()=>{
        throw new RequestError("Не удалось получить фото. Проверь статус ещё раз.",502);
      });
    }
  }
  return photoStudio(revision);
}
