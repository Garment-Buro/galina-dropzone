import { SIZE_FIT_RANGES } from "@/lib/gb-constructor/constants";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sizes } from "@/lib/contracts";
import { uploadCookie, uploadArtwork, photoGallery, originalForSave } from "@/lib/server/design-originals";
import { prepareRender, resolveRender } from "@/lib/server/design-previews";
import { getPartner, partnerSessionCookie } from "@/lib/server/partners";
import { getPublicProduct, partnerProduct, type ItemRow } from "@/lib/server/products";
import { database } from "@/lib/server/db";
import { RequestError } from "@/lib/server/errors";
import { fieldStylesSchema } from "@/lib/server/validation";

const schema = z.object({
  slug:z.string().min(1).max(100), revision:z.uuid(), size:z.enum(sizes), look:z.boolean().optional(),
  fit:z.object({widthCm:z.int(),lengthCm:z.int(),sleeveMode:z.enum(["standard","height"])}).optional(),
  fields:z.record(z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),z.string().max(48)).default({}),
  fieldStyles: fieldStylesSchema.optional(),
}).refine(({fit,size})=>{
  const {width,length}=SIZE_FIT_RANGES[size];
  return !fit || fit.widthCm>=width.min && fit.widthCm<=width.max && fit.lengthCm>=length.min && fit.lengthCm<=length.max;
});
async function handle(request:NextRequest, context:{params:Promise<{path:string[]}>}) {
  const origin = process.env.DROPZONE_PUBLIC_ORIGIN || request.nextUrl.protocol+"//"+request.headers.get("host");
  const json = (body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
  try {
    const {path} = await context.params;
    const owner = getPartner(request.cookies.get(partnerSessionCookie)?.value)?.identityId;
    const uploader = z.uuid().safeParse(request.cookies.get(uploadCookie)?.value).data;
    if (request.method === "GET" && path[0] === "photos" && path.length === 2) {
      const photo = await originalForSave(path[1], owner, uploader);
      const thumbnail = request.nextUrl.searchParams.has("thumbnail");
      const bytes = thumbnail ? await sharp(photo.bytes).autoOrient().resize(180, 180, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 90 }).toBuffer() : photo.bytes;
      return new Response(new Uint8Array(bytes), { headers: {
        "Content-Type": thumbnail ? "image/webp" : "image/" + photo.format,
        "Cache-Control": "private, no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      } });
    }
    if (request.method==="POST") {
      if (request.headers.has("origin") && request.headers.get("origin")!==new URL(origin).origin) throw new RequestError("Неверный источник.",403);
      if (path[0]==="session") {
        const session = uploader ?? randomUUID();
        const response=json({ok:true, photos: photoGallery(session, owner)});
        if (!uploader) response.cookies.set(uploadCookie,session,{httpOnly:true,secure:origin.startsWith("https:"),sameSite:"lax",path:"/",maxAge:7*86400});
        return response;
      }
      if (path[0]==="original" && uploader) {
        const result = await uploadArtwork(request,uploader,owner);
        return json(result, "originalId" in result ? 201 : 202);
      }
      if (path[0]==="preview") {
        if (Number(request.headers.get("content-length"))>64000) throw new RequestError("Слишком длинное значение.",413);
        const parsed = schema.safeParse(await request.json().catch(()=>null));
        if (!parsed.success) throw new RequestError("Проверьте текст.");
        const {slug,revision,size,fields,fieldStyles,look} = parsed.data;
        let product = getPublicProduct(slug);
        if (!product && owner) {
          const item = database().prepare("SELECT * FROM partner_items WHERE slug=? AND partner_id=?").get(slug,owner) as ItemRow|undefined;
          if (item) product = partnerProduct(item);
        }
        if (!product || product.constructorDesignId!==revision || !product.sizes.includes(size)) throw new RequestError("Макет недоступен.",404);
        const result = prepareRender(product,size,fields,true,false,parsed.data.fit,fieldStyles);
        const suffix = look ? "/look" : "";
        return json({front:result.front+suffix,back:result.back+suffix,flat:result.front,flatBack:result.back,boxes:result.boxes});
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
