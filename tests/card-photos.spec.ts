import { expect,test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { database } from "@/lib/server/db";
import { cardPhotoAction } from "@/lib/server/card-photos";
import { photoImage, photoStudio } from "@/lib/server/photo-store";
import { getPublicProduct } from "@/lib/server/products";

test("Фото карточки · запуск, безопасный повтор, выбор и доступ к снимку",async ({},info)=>{
  process.env.DROPZONE_DB_PATH=info.outputPath("photos-test.sqlite");
  process.env.NEXUSAPI_API_KEY="test-key";
  process.env.NEXUS_CARD_PROMPT="Тестовый промпт";
  const db=database();
  const owner=randomUUID(),item=randomUUID(),revision=randomUUID();
  db.prepare(`INSERT INTO partners(identity_id,verification_method,tax_status,offer_accepted_at,data_accepted_at,
    parent_consent,self_employed_verified) VALUES(?,'support','person','','',0,0)`).run(owner);
  db.prepare(`INSERT INTO partner_items(id,partner_id,slug,name,model_id,color,size,inscription,status)
    VALUES(?,?,'photo-test','Худи','garment-buro-7','black','M','','draft')`).run(item,owner);
  const draft={modelBounds:{x:35,y:10,width:730,height:780},customization:{
    modelImages:{front:"/gb-constructor/models/straight-front.jpeg",back:"/gb-constructor/models/straight-back.jpeg"},
    selectedSize:"M",garment:{widthCm:73,heightCm:78},decorations:[{
      uid:"name",view:"back",originalWidth:116,originalHeight:72,widthCm:11.6,heightCm:7.2,x:400,y:440,scale:1,rotation:0,
      text:{content:"Анна",fontId:"mono",fontSize:40,editable:true,maxLength:12,color:"#ffffff"},
    }],
  }};
  db.prepare(`INSERT INTO partner_constructor_designs VALUES(?,?,7,?,3900,'M','black','draft',1,X'',X'')`)
    .run(revision,item,JSON.stringify(draft));
  const result=await sharp({create:{width:60,height:80,channels:3,background:"red"}}).png().toBuffer();
  const original=globalThis.fetch;
  const calls:{key:string|null; body:string}[]=[];
  let checks=0;
  globalThis.fetch=async (url,options)=>{
    if (String(url)==="https://nexusapi.dev/generate") {
      const headers=new Headers(options?.headers);
      if (headers.get("Authorization")!=="Bearer test-key") throw new Error("Missing token");
      calls.push({key:headers.get("Idempotency-Key"),body:String(options?.body)});
      if (calls.length===1) throw new Error("lost response");
      return Response.json({task_id:"task-1"});
    }
    if (String(url)==="https://nexusapi.dev/tasks/task-1")
      return Response.json(++checks===1 ? {status:"processing"} : {status:"completed",result:{image_urls:["https://cdn.example.test/photo.png"]}});
    if (String(url)==="https://cdn.example.test/photo.png" && !options?.headers)
      return new Response(new Uint8Array(result));
    throw new Error("Unexpected request");
  };
  try {
    const input={item,revision,side:"back",action:"generate",id:null};
    await expect(cardPhotoAction("other",input)).rejects.toMatchObject({status:404});
    await expect(cardPhotoAction(owner,{...input,prompt:"injection"})).rejects.toMatchObject({status:400});
    await expect(cardPhotoAction(owner,{...input,revision:randomUUID()})).rejects.toMatchObject({status:409});
    const [studio]=await Promise.all([cardPhotoAction(owner,input),cardPhotoAction(owner,input)]);
    expect(calls).toHaveLength(1);
    const id=studio.latest.back!.id;
    const params=JSON.parse(calls[0].body).params;
    expect(params).toMatchObject({model_name:"nano-banana-3",image_size:"2K",aspect_ratio:"3:4",prompt:"Тестовый промпт Вид строго со спины."});
    expect(params.image_urls[0]).toMatch(/^data:image\/webp;base64,/);
    db.prepare("UPDATE card_photos SET created=created-60000 WHERE id=?").run(id);
    expect(photoStudio(revision).latest.back?.state).toBe("retry");
    const run=(action:string)=>cardPhotoAction(owner,{...input,id,action});
    await run("generate");
    expect(calls[1].key).toBe(id);
    expect(calls[1].body===calls[0].body).toBeTruthy();
    expect((await run("check")).latest.back?.state).toBe("pending");
    expect((await run("check")).latest.back?.state).toBe("ready");
    expect((await sharp(photoImage(id,owner)).metadata()).format).toBe("webp");
    expect(()=>photoImage(id,"other")).toThrow();
    await run("select");
    expect(()=>photoImage(id)).toThrow();
    db.prepare("UPDATE partner_items SET status='published' WHERE id=?").run(item);
    const product=getPublicProduct("photo-test")!;
    expect(product.cardPhotos).toEqual({back:"/api/design/photo/"+id});
    expect(product.image).toContain("/api/gb-preview/");
    expect(photoImage(id).length).toBeGreaterThan(0);
    await run("hide");
    expect(()=>photoImage(id)).toThrow();
    process.env.NEXUS_PARTNER_DAILY_LIMIT="1";
    await expect(run("generate")).rejects.toMatchObject({status:429});
    delete process.env.NEXUS_PARTNER_DAILY_LIMIT;
    let collect:(()=>Promise<void>)|undefined;
    await cardPhotoAction(owner,{...input,side:"front"},callback=>{collect=callback;});
    expect(collect).toBeDefined();
    await collect!();
    expect(photoStudio(revision).latest.front?.state).toBe("ready");
    expect(calls).toHaveLength(3);
  } finally {
    globalThis.fetch=original;
    db.close();
    globalThis.galinaDropzoneDatabase=undefined;
    delete process.env.NEXUSAPI_API_KEY;
    delete process.env.NEXUS_CARD_PROMPT;
    delete process.env.DROPZONE_DB_PATH;
  }
});
