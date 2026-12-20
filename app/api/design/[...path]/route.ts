import { SIZE_FIT_RANGES } from "@/lib/gb-constructor/constants";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sizes } from "@/lib/contracts";
import { uploadCookie, uploadArtwork } from "@/lib/server/design-originals";
import { prepareRender, resolveRender } from "@/lib/server/design-previews";
import { getPartner, partnerSessionCookie } from "@/lib/server/partners";
import { getPublicProduct, partnerProduct, type ItemRow } from "@/lib/server/products";
import { database } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { k52SelectionSchema } from "@/lib/gb-constructor/k52-dimensions";
import { prepareK52Pattern } from "@/lib/server/k52-preview";
import { prepareQaPngBackPrint } from "@/lib/server/k52-qa-back-print";
import { qaPngEnabled } from "@/lib/server/production/qa-cut";

const schema = z.object({
  slug:z.string().min(1).max(100), revision:z.uuid(), size:z.enum(sizes), look:z.boolean().optional(),
  fit:z.object({widthCm:z.int(),lengthCm:z.int(),sleeveMode:z.enum(["standard","height"])}).optional(),
  fields:z.record(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),z.string().max(48)).default({}),
}).refine(({fit,size})=>{
  const {width,length}=SIZE_FIT_RANGES[size];
  return !fit || fit.widthCm>=width.min && fit.widthCm<=width.max && fit.lengthCm>=length.min && fit.lengthCm<=length.max;
});
async function handle(request:NextRequest, context:{params:Promise<{path:string[]}>}) {
  const origin = process.env.DROPZONE_PUBLIC_ORIGIN || request.nextUrl.protocol+"//"+request.headers.get("host");
  const json = (body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
  try {
    const {path} = await context.params;
    const partner = getPartner(request.cookies.get(partnerSessionCookie)?.value);
    const owner = partner?.identityId;
    if (request.method==="POST") {
      if (request.headers.has("origin") && request.headers.get("origin")!==new URL(origin).origin) throw new RequestError("Неверный источник.",403);
      const uploader = z.uuid().safeParse(request.cookies.get(uploadCookie)?.value).data;
      if (path.length===1 && (path[0]==="k52-qa-png" || path[0]==="k52-qa-cad-preview")) {
        if(!qaPngEnabled()) throw new RequestError("Учебный PNG недоступен.",404);
        if(!owner || !partner?.verifiedEmail) throw new RequestError("Нужен подтверждённый учебный кабинет.",401);
        if(path[0]==="k52-qa-png") return json(await uploadArtwork(request,"k52-qa:"+owner,owner),201);
        if(Number(request.headers.get("content-length"))>16_384) throw new RequestError("Слишком большой запрос.",413);
        const selection=k52SelectionSchema.safeParse(await request.json().catch(()=>null)).data;
        if(!selection?.qaPng) throw new RequestError("Проверьте параметры учебного PNG.",422);
        const pattern=await prepareK52Pattern(selection);
        const {preview,pixels,interactivePreview}=await prepareQaPngBackPrint(pattern.bytes,"preview",pattern.calculationId,selection.qaPng,owner);
        if(request.headers.get("accept")==="application/json") {
          return NextResponse.json(interactivePreview,{headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
        }
        return new Response(new Uint8Array(preview),{headers:{"Content-Type":"image/svg+xml","Cache-Control":"private, no-store",
          "X-K52-PNG-Width":String(pixels.width),"X-K52-PNG-Height":String(pixels.height),
          "X-Content-Type-Options":"nosniff","Content-Security-Policy":"sandbox; default-src 'none'; img-src data:"}});
      }
      if (path[0]==="session") {
        const response=json({ok:true});
        if (!uploader) response.cookies.set(uploadCookie,randomUUID(),{httpOnly:true,secure:origin.startsWith("https:"),sameSite:"lax",path:"/",maxAge:7*86400});
        return response;
      }
      if (path[0]==="original" && uploader) return json(await uploadArtwork(request,uploader),201);
      if (path[0]==="preview") {
        if (Number(request.headers.get("content-length"))>64000) throw new RequestError("Слишком длинное значение.",413);
        const parsed = schema.safeParse(await request.json().catch(()=>null));
        if (!parsed.success) throw new RequestError("Проверьте текст.");
        const {slug,revision,size,fields,look} = parsed.data;
        let product = getPublicProduct(slug);
        if (!product && owner) {
          const item = database().prepare("SELECT * FROM partner_items WHERE slug=? AND partner_id=?").get(slug,owner) as ItemRow|undefined;
          if (item) product = partnerProduct(item);
        }
        if (!product || product.constructorDesignId!==revision || !product.sizes.includes(size)) throw new RequestError("Макет недоступен.",404);
        const result = prepareRender(product,size,fields,true,false,parsed.data.fit);
        const suffix = look ? "/look" : "";
        return json({front:result.front+suffix,back:result.back+suffix,flat:result.front,flatBack:result.back});
      }
    }
    if (request.method==="GET" && path[0]==="render" && (path[2]==="front" || path[2]==="back")) {
      const file = await resolveRender(path[1],path[2],path[3]==="look",owner);
      return new Response(new Uint8Array(file),{headers:{"Content-Type":"image/webp","Cache-Control":"private, max-age=3600","X-Content-Type-Options":"nosniff"}});
    }
    throw new RequestError("Не найдено.",404);
  } catch (error) {
    if (error instanceof RequestError) return json({error:error.message},error.status);
    console.error("Design rendering",error);
    return json({error:"Не удалось подготовить макет."},500);
  }
}
export {handle as GET,handle as POST};
