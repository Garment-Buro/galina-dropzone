import sharp from "sharp";
import { z } from "zod";
import type { PhotoSide } from "@/lib/partner-release";
import { RequestError } from "./errors";

const defaultPrompt = "Создай реалистичную студийную фотографию для карточки одежды. Взрослая модель в худи с референса, нейтральный светло-серый фон, мягкий рассеянный свет. Покажи худи целиком. Точно сохрани крой, цвет, молнию, рисунки, надписи, их размер и расположение. Не добавляй логотипы, подписи и водяные знаки.";

async function nexus(path:string, key:string, init:RequestInit = {}) {
  const response = await fetch("https://nexusapi.dev/"+path, {
    ...init, headers:{Authorization:"Bearer "+key,...init.headers},
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    // A lost response or 409 may mean the paid job already exists.
    if (path==="generate" && [400,401,402,403,404,422,429].includes(response.status))
      throw new RequestError("Сервис не принял запрос на фото. Попробуй позже.",503);
    throw new Error("NexusAPI "+response.status);
  }
  return response.json();
}

export async function startPhoto(key:string, id:string, side:PhotoSide, reference:Buffer) {
  const prompt = process.env.NEXUS_CARD_PROMPT?.trim() || defaultPrompt;
  const params = {
    model_name:"nano-banana-3", aspect_ratio:"3:4", image_size:"2K",
    prompt:prompt + (side==="front" ? " Вид строго спереди." : " Вид строго со спины."),
    image_urls:["data:image/webp;base64,"+reference.toString("base64")],
  };
  const result = await nexus("generate",key,{
    method:"POST", headers:{"Content-Type":"application/json","Idempotency-Key":id},
    body:JSON.stringify({params}),
  });
  return z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/).parse(result.task_id);
}

export async function readPhoto(key:string, task:string) {
  const result = await nexus("tasks/"+encodeURIComponent(task),key);
  if (result.status==="failed") return "failed";
  if (result.status!=="completed") return "pending";

  // Only accept the result URL from the authenticated task, never from the browser.
  const url = new URL(result.result.image_urls[0]);
  if (url.protocol!=="https:" || url.port || url.username || url.password) throw new Error("Invalid photo URL");
  const response = await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(25000)});
  if (!response.ok || !response.body) throw new Error("Photo unavailable");
  const chunks:Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  while (true) {
    const {value:chunk,done} = await reader.read();
    if (done) break;
    size += chunk.length;
    if (size>24*1024*1024) { await reader.cancel(); throw new Error("Photo too large"); }
    chunks.push(chunk);
  }
  const image = sharp(Buffer.concat(chunks),{limitInputPixels:24_000_000});
  const {format} = await image.metadata();
  if (!["png","jpeg","webp"].includes(format)) throw new Error("Invalid photo type");
  return image.autoOrient().resize(1536,2048,{fit:"inside",withoutEnlargement:true}).webp({quality:92}).toBuffer();
}
