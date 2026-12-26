import { chooseSize } from "./choose-size";
import { expect,test,type APIRequestContext,type APIResponse,type BrowserContext } from "@playwright/test";
import { createHash,randomBytes,randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import sharp from "sharp";
import { employeeStations } from "../lib/production/adminTypes";

const baseURL=process.env.DROPZONE_TEST_URL ?? "http://127.0.0.1:3000";
const path=process.env.DROPZONE_TEST_DATABASE;
test.skip(!path,"Только на изолированном сервере с тестовой БД");
test.use({baseURL,viewport:{width:390,height:844},reducedMotion:"reduce"});

function testDatabase() {
  if (!path || new URL(baseURL).hostname!=="127.0.0.1" || !/(?:qa|test)[\w-]*\.sqlite$/.test(resolve(path))) throw Error("Нужна локальная QA-база.");
  const db=new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON");
  return db;
}

async function account(db:DatabaseSync,context:BrowserContext) {
  const identity=randomUUID(),email=identity+"@example.test";
  const token=randomBytes(32).toString("base64url");
  db.prepare(`INSERT INTO partners(identity_id,verification_method,tax_status,offer_accepted_at,data_accepted_at,parent_consent,
    self_employed_verified,verified_email,display_name) VALUES(?,'support','person',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,0,0,?,'Мария')`)
    .run(identity,email);
  db.prepare("INSERT INTO partner_credentials VALUES(?,?, 'Мария Иванова','1995-02-02','unused')").run(identity,email);
  db.prepare("INSERT INTO partner_sessions VALUES(?,?,?)").run(createHash("sha256").update(token).digest("hex"),identity,Date.now()+300000);
  await context.addCookies([{url:baseURL,name:"dropzone_partner",value:token}]);
  return identity;
}
const post=(r:APIRequestContext,url:string,data:object={})=>r.post("/api/"+url,{data});
async function checked(response:Pick<APIResponse,'ok'|'text'|'json'>) {
  expect(response.ok(),response.ok()?"":(await response.text()).slice(0,512)).toBeTruthy();
  return response.json();
}
const checkout={delivery:{method:"pickup"},recipient:{name:"Мария Иванова",noPatronymic:true,phone:"+79000000000"},payment:"card",offerAccepted:true,privacyAccepted:true};
const order=(request:APIRequestContext,selection:object,quantity=1,requestId=randomUUID())=>post(request,"orders",{requestId,items:[{selection,quantity}],checkout});

test("Черновик → образец → цех → СДЭК → согласование → заказ по ссылке",async({page,browser,request},testInfo)=>{
  test.setTimeout(120000);
  const api=page.request;
  await api.get("/api/customer");
  await request.get("/api/production/me",{headers:{Cookie:"dz_workshop=unassigned"}});
  const db=testDatabase();
  const author=await account(db,page.context());
  const buyer=await browser.newContext({baseURL});
  await account(db,buyer);
  const staff=await browser.newContext({baseURL,viewport:{width:1450,height:940}});
  const userToken=randomBytes(32).toString("base64url");
  const staffId=db.prepare("INSERT INTO staff(profile,root) VALUES(?,1)").run(JSON.stringify({
    first_name:"Пилот",last_name:"Цех",status:"active",availability:"available",primary_station:"tech",stations:employeeStations,
  })).lastInsertRowid;
  db.prepare("INSERT INTO staff_session VALUES(?,?,?)").run(createHash("sha256").update(userToken).digest("hex"),staffId,Date.now()+300000);
  await staff.addCookies([{url:baseURL,name:"dz_workshop",value:userToken}]);
  const crm=staff.request;
  const admin=(url:string)=>"/api/production/"+url;
  const image=await sharp({create:{width:1100,height:1100,channels:4,background:"#f59b27"}}).png().toBuffer();
  await checked(await post(api,"design/session"));
  const upload=await checked(await api.post("/api/design/original",{data:image,headers:{"Content-Type":"image/png"}}));
  const placeholder="data:image/png;base64,"+image.toString("base64");
  const layer={uid:"name",variantId:"custom_1",categoryId:"prints",view:"back",name:"Анна",price:0,image:placeholder,
    originalWidth:116,originalHeight:72,widthCm:11.6,heightCm:7.2,x:400,y:243,scale:1,rotation:0,
    text:{content:"Анна",fontId:"mono",fontSize:40,editable:true,maxLength:12,color:"#ffffff"}};
  const fixed={...layer,uid:"logo",variantId:"custom_2",text:undefined,view:"front",originalId:upload.originalId,originalWidth:90,originalHeight:90,x:302,y:380,rotation:10};
  const revision=randomUUID();
  const input={requestId:revision,status:"draft",name:"GB 01",productId:7,draft:{activeView:"front",canvasPixelSize:{width:800,height:800},
    modelBounds:{x:35,y:10,width:730,height:780},customization:{kind:"constructor",selectedSize:"M",selectedColor:"Черный",
    modelImages:{front:"/gb-constructor/models/straight-front.jpeg",back:"/gb-constructor/models/straight-back.jpeg"},
    canvas:{widthCm:80,heightCm:80},garment:{widthCm:73,heightCm:78},fit:{selectedSize:"M",sleeveMode:"height",lengthCm:176,widthCm:73,
      lengthRange:{min:162,max:188},widthRange:{min:72,max:88}},decorations:[layer,fixed],totalPrice:1}}};
  expect((await post(buyer.request,"partner/constructor",input)).status()).toBe(403);
  expect((await post(api,"partner/constructor",{...input,status:"published"})).status()).toBe(409);
  const saved=await checked(await post(api,"partner/constructor",input));
  const {slug,id}=saved.item;
  const endpoint="partner/items/"+id;
  const release=async()=>checked(await api.get("/api/"+endpoint));
  const view=await release();
  expect(view.product.price).toBe(4060);
  expect(view.issue).toBeUndefined();
  expect((await buyer.request.get("/api/"+endpoint)).status()).toBe(404);
  expect((await buyer.request.get("/api/gb-preview/"+revision+"/front")).status()).toBe(404);
  await page.goto("/partner/items/"+id);
  await expect(page.getByRole("button",{name:/Заказать образец/})).toBeEnabled();
  await page.getByRole("button",{name:"На модели"}).click();
  await expect(page.locator("main img").first()).toHaveAttribute("src",/\/front\/look/);
  await page.locator("main img").first().evaluate((el:HTMLImageElement)=>el.decode());
  await page.screenshot({path:testInfo.outputPath("draft.png"),fullPage:true});
  await page.evaluate(()=>localStorage.setItem("galina-dropzone-cart","[]"));
  await page.getByRole("button",{name:/Заказать образец/}).click();
  await expect(page).toHaveURL(/\/checkout\?sample=/);
  await expect(page.getByRole("heading",{name:/Образец · GB 01/})).toBeVisible();
  await expect(page.getByRole("link",{name:/Бизнес-профиль/})).toHaveAttribute("href","/partner/items/"+id);
  expect(await page.evaluate(()=>localStorage.getItem("galina-dropzone-cart"))).toBe("[]");
  expect((await order(buyer.request,view.sampleSelection)).status()).toBe(403);
  const incomplete = await post(api,"orders",{
    requestId:randomUUID(),items:[{selection:view.sampleSelection,quantity:1}],
    checkout:{...checkout,recipient:{name:"Мария",phone:checkout.recipient.phone}},
  });
  expect(incomplete.status()).toBe(400);
  const req=randomUUID();
  const dashboardItem = async () => (await checked(await api.get("/api/partner/dashboard"))).items.find((item:{id:string})=>item.id===id);
  expect((await dashboardItem()).hasSample).toBeFalsy();
  const {order:sample}=await checked(await order(api,view.sampleSelection,1,req));
  expect((await dashboardItem()).hasSample).toBe(true);
  await page.goto("/checkout/"+sample.id);
  await expect(page.getByRole("link",{name:/Вернуться к вещи/})).toHaveAttribute("href","/partner/items/"+id);
  await expect(page.getByRole("link",{name:"Открыть заказ в кабинете"})).toHaveCount(0);
  expect((await checked(await order(api,view.sampleSelection,1,req))).order.id).toBe(sample.id);
  expect((await order(api,view.sampleSelection)).status()).toBe(409);
  // Simulate process interruption just after the reservation. Retry must freeze the artwork again.
  db.prepare("DELETE FROM order_artwork WHERE line_id=?").run(sample.items[0].id);
  await checked(await post(api,"orders/"+sample.id+"/pay"));
  expect(db.prepare("SELECT length(front) AS n FROM order_artwork WHERE line_id=?").get(sample.items[0].id)?.n).toBeGreaterThan(100);
  await checked(await post(api,"orders/"+sample.id+"/pay"));
  expect(db.prepare("SELECT count(*) n FROM commissions WHERE order_id=?").get(sample.id)?.n).toBe(0);
  expect((await post(api,endpoint,{action:"approve",revision})).status()).toBe(409);
  const num=Number(db.prepare("SELECT rowid AS num FROM orders WHERE id=?").get(sample.id)?.num);
  const projectUrl=admin("projects/"+num);
  expect((await api.get(projectUrl)).status()).toBe(401);
  const project=await checked(await crm.get(projectUrl));
  expect(project.units).toHaveLength(1);
  const unit=project.units[0].id;
  const station=await staff.newPage();
  await station.goto("/production/floor?project="+num);
  await expect(station.getByText("Образец · GB 01").first()).toBeVisible();
  await station.screenshot({path:testInfo.outputPath("floor.png"),fullPage:true});
  const file=admin("units/"+unit);
  expect((await buyer.request.get(file+"/original/logo")).status()).toBe(401);
  expect((await crm.get(file+"/original/logo")).status()).toBe(200);
  expect((await (await crm.get(file+"/original/logo")).body()).equals(image)).toBeTruthy();
  const svg=await (await crm.get(file+"/sheet/back")).text();
  expect(svg).toContain("mm");
  expect(svg).toContain("<path");
  expect(svg).not.toContain("Анна");
  const spec=await checked(await crm.get(file+"/specification"));
  expect(spec).toMatchObject({version:2,heightCm:176,garmentLengthCm:78,widthCm:73,revision});
  expect(spec.layers[0]).toMatchObject({uid:"name",centerOffsetCm:0,centerOffsetYCm:-15.7});
  let version=project.version;
  // Exercise the terminal itself, including the job filter for generated DTF artwork.
  station.setDefaultTimeout(7500);
  const choose=async(name:RegExp)=>{
    const detail=station.waitForResponse(r=>r.request().method()==="GET" && r.url().includes(projectUrl+"?"));
    await station.getByRole("navigation",{name:"Производственный контур"}).getByRole("button",{name}).click();
    expect((await detail).ok()).toBe(true);
    await expect(station.getByRole("button",{name:/Образец · GB 01 · M/})).toBeVisible();
  };
  const submit=async(name:RegExp,checkbox=false)=>{
    const result=station.waitForResponse(r=>r.url().includes(projectUrl+"/commands"));
    const updated=station.waitForResponse(r=>r.request().method()==="GET" && r.url().includes(projectUrl+"?"));
    if (checkbox) await station.getByRole("checkbox",{name}).click();
    else await station.getByRole("button",{name}).click();
    const res=await result;
    expect((await checked(res)).version).toBe(++version);
    const headers={"Idempotency-Key":res.request().headers()["idempotency-key"]};
    expect((await checked(await crm.post(res.url(),{headers,data:res.request().postDataJSON()}))).version).toBe(version);
    expect((await updated).ok()).toBe(true);
  };
  await submit(/Подтвердить учебное задание|Техкарта и лекала проверены/);
  await submit(/Подтвердить заказ/);
  await choose(/DTF-печатник/);
  await submit(/Подтвердить DTF/);
  const ready=await checked(await crm.get(projectUrl));
  const publicLabel=await checked(await request.get(admin("labels/"+ready.public_token)));
  expect(JSON.stringify(publicLabel)).not.toContain("Мария");
  const qr=await crm.get("/api/qr-code?size=256&path="+encodeURIComponent("/production/label?token="+ready.public_token));
  expect(qr.headers()["content-type"]).toBe("image/png");
  await choose(/Технолог/);
  await submit(/Передать в раскрой/);
  await choose(/Закройщик/);
  await station.getByRole("checkbox",{name:/Крой завёрнут/}).check();
  await submit(/Завершить.*Раскрой/);
  await choose(/DTF-печатник/);
  await expect(station.getByRole("button",{name:/Взять в работу/})).toBeEnabled();
  await station.screenshot({path:testInfo.outputPath("printing.png"),fullPage:true});
  await submit(/Взять в работу/);
  await submit(/Готово · выпустить QR наклейки/);
  await choose(/Комплектовщик/);
  await submit(/Наклейка получена/);
  await submit(/GB 01/,true);
  await submit(/Мешок изделия собран/);
  await choose(/Цех/);
  await station.getByRole("checkbox",{name:/Проверены размер/}).check();
  await station.getByRole("checkbox",{name:/Проверены швы/}).check();
  await submit(/Цех и ВТО завершены/);
  await choose(/Упаковщик/);
  await submit(/Завершить.*Упаковка/);
  await submit(/Все вещи вложены/);
  const op=admin("admin/orders/"+num+"/operations");
  // A post-packing incident must stop both shipment creation and physical dispatch until resolved.
  await checked(await crm.post(projectUrl+"/commands?station=shipping",{headers:{"Idempotency-Key":randomUUID()},
    data:{expected_version:version,action:"report_issue",unit_id:unit,note:"Проверить пломбу перед отправкой"}}));
  const issue=db.prepare("SELECT id FROM support_tickets WHERE production_unit_id=?").get(unit)!.id;
  expect((await crm.post(op,{data:{action:"shipment"}})).status()).toBe(409);
  await checked(await crm.post(admin("admin/problems/"+issue+"/route"),{data:{target:"resume",expected_version:1,comment:"Проверено"}}));
  version+=2;
  const state=await checked(await crm.post(op,{data:{action:"shipment"}}));
  expect((await crm.post(op,{data:{action:"refund",amount:sample.total,operationId:randomUUID()}})).status()).toBe(409);
  await choose(/Отправка/);
  await station.getByLabel("Трек-номер").fill(state.shipment.trackingNumber);
  await station.getByLabel("Подтверждение передачи").fill("Тестовая передача курьеру");
  await submit(/Зафиксировать отправку/);
  await checked(await crm.post(op,{data:{action:"delivered"}}));
  expect((await release()).sample.stage).toBe("delivered");
  await checked(await post(api,endpoint,{action:"approve",revision}));
  await checked(await post(api,endpoint,{action:"rename",revision,name:"Команда"}));
  await page.goto("/constructor?mode=partner&item="+id);
  await page.getByRole("button",{name:"ДАЛЕЕ",exact:true}).click();
  const panel=page.locator("[data-publication]");
  await expect(panel.getByRole("button",{name:"Опубликовать"})).toBeEnabled();
  for (const [field,value] of [["Цена","7900"],["Тираж","2"],["Описание","Лимитированная серия"]]) {
    await panel.getByRole("button",{name:new RegExp("^"+field)}).click();
    const modal=panel.getByRole("dialog");
    await modal.getByLabel(field,{exact:true}).last().fill(value);
    await modal.getByRole("button",{name:"Сохранить"}).click();
    await expect(panel.getByRole("button",{name:"Опубликовать"})).toBeEnabled();
  }
  await expect(panel).toContainText(/3\s*840\s*₽/);
  await panel.getByRole("button",{name:"Опубликовать"}).click();
  await page.getByRole("button",{name:"Подтвердить публикацию"}).click();
  await expect(page).toHaveURL("/partner/items/"+id);
  expect((await release()).published).toBe(true);
  expect((await dashboardItem()).hasSample).toBeFalsy();
  expect((await release()).product).toMatchObject({name:"Команда",price:7900,description:"Лимитированная серия"});
  expect((await checked(await post(api,endpoint,{action:"publish",revision}))).published).toBe(true);
  expect((await post(api,endpoint,{action:"rename",revision,name:"Изменено"})).status()).toBe(409);
  expect((await post(api,"partner/constructor",{...input,itemId:id,requestId:randomUUID(),previousRevision:revision})).status()).toBe(409);
  const shop=await buyer.newPage();
  const preview=shop.waitForRequest(r=>r.url().endsWith("/api/design/preview"));
  await shop.goto("/product/"+slug);
  expect((await preview).postDataJSON().fit).toEqual({widthCm:73,lengthCm:176,sleeveMode:"height"});
  await shop.getByRole("button",{name:"Размер: —"}).click();
  await shop.getByRole("button",{name:"M",exact:true}).click();
  await expect(shop.getByRole("slider",{name:/Ширина/})).toHaveValue("73");
  await expect(shop.getByText("Ширина: 68")).toBeVisible();
  await expect(shop.getByText(/Соответствуют росту 176 см/)).toBeVisible();
  await shop.close();
  const selection={kind:"product",slug,size:"XS",constructorDesignId:revision,customization:{color:"black",lettering:[],fields:{name:"Никита"}}};
  for (const fields of [{},{logo:"мой",name:"Имя"},{name:"Слишком длинная надпись"},{name:"🐚"}]) {
    expect((await order(buyer.request,{...selection,customization:{...selection.customization,fields}})).status()).toBe(400);
  }
  const {order:purchase}=await checked(await order(buyer.request,selection,2));
  await checked(await post(buyer.request,"orders/"+purchase.id+"/pay"));
  const search=await checked(await crm.get(admin("admin/orders?q="+encodeURIComponent("№ "+purchase.id.slice(0,8)))));
  expect(search.items[0].reference).toBe(purchase.id);
  const original=await checked(await buyer.request.get("/api/customer/orders/"+purchase.id));
  expect(original.order.items[0].inscription).toBe("Никита");
  const units=db.prepare("SELECT specification FROM production_units u JOIN order_items i ON i.id=u.line_id WHERE i.order_id=?").all(purchase.id);
  expect(units).toHaveLength(2);
  expect(JSON.parse(String(units[0].specification)).layers[0].text.content).toBe("Никита");
  const xs=JSON.parse(String(units[0].specification));
  const logo=xs.layers.find((l:{uid:string})=>l.uid==="logo");
  expect(logo).toMatchObject({widthCm:9,heightCm:9,rotation:10});
  expect(logo.centerOffsetCm).toBeCloseTo(-9.8*64/73,2);
  expect(logo.centerOffsetYCm).toBeCloseTo(-2*64/73,2);
  expect(db.prepare("SELECT count(*) AS n FROM commissions WHERE partner_id=?").get(author)?.n).toBe(1);
  expect(purchase.items[0].price).toBe(7900);
  expect(db.prepare("SELECT amount FROM commissions WHERE order_id=?").get(purchase.id)?.amount).toBe(7680);
  expect((await order(buyer.request,{...selection,size:"L"},1)).status()).toBe(409);
  expect((await order(buyer.request,selection,9)).status()).toBe(409);
  await page.goto("/partner/items/"+id);
  await expect(page.getByText("Приём заказов открыт").first()).toBeVisible();
  await expect(page.getByText("Изменить дизайн")).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath("published.png"),fullPage:true});
  await station.goto("/production");
  await station.getByRole("button",{name:"Все заказы",exact:true}).click();
  await expect(station.getByText("Мария Иванова").first()).toBeVisible();
  await station.screenshot({path:testInfo.outputPath("orders.png"),fullPage:true});
  await buyer.close();await staff.close();db.close();
});

test("Принт на рукаве сохраняется без рамок и доступен для заказа образца",async({page},info)=>{
  await page.request.get("/api/customer");
  const db=testDatabase();
  try { await account(db,page.context()); } finally { db.close(); }
  await page.goto("/constructor?mode=partner&productId=6");
  await page.getByRole("button",{name:"Закрыть инструкцию конструктора"}).click();
  await chooseSize(page);
  await page.getByRole("button",{name:/Принт 01/}).click();
  const layer=page.locator("div[data-hardware]");
  const garment=page.locator("[data-constructor-canvas] [data-camera] > img");
  await expect(layer).toBeVisible();
  await expect(page.locator("[data-print-zone]")).toHaveCount(0);
  const position=async()=>{
    const image=(await garment.boundingBox())!, print=(await layer.boundingBox())!;
    return {
      x:(print.x+print.width/2-image.x-image.width/2)/image.width,
      y:(print.y+print.height/2-image.y-image.height/2)/image.width,
    };
  };
  const print=(await layer.boundingBox())!, image=(await garment.boundingBox())!;
  await page.mouse.move(print.x+print.width/2,print.y+print.height/2);
  await page.mouse.down();
  await page.mouse.move(image.x+image.width*.20,image.y+image.height/2+image.width*.06,{steps:10});
  await page.mouse.up();
  const saved=await position();
  expect(saved.x).toBeCloseTo(-.30,2);
  expect(saved.y).toBeCloseTo(.06,2);
  await expect(page.getByText(/зону нанесения/)).toHaveCount(0);
  await page.screenshot({path:info.outputPath("sleeve.png")});
  await page.getByRole("button",{name:"СОХРАНИТЬ",exact:true}).click();
  await expect(page).toHaveURL(/\/constructor\?mode=partner&item=/);
  await expect(layer).toBeVisible();
  await page.getByRole("button",{name:"К карточке"}).click();
  await expect(page.getByRole("button",{name:/Заказать образец/})).toBeEnabled();
  await page.getByText("Изменить дизайн",{exact:true}).first().click();
  await expect(layer).toBeVisible();
  await expect.poll(position).toEqual({x:expect.closeTo(saved.x,3),y:expect.closeTo(saved.y,3)});
});

test("Качество принта, обращение по образцу и запрет публикации после правок",async({page})=>{
  const api=page.request;
  await api.get("/api/customer");
  const db=testDatabase();
  const author=await account(db,page.context());
  try {
    await checked(await post(api,"design/session"));
    const blank=await sharp({create:{width:80,height:80,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer();
    expect((await api.post("/api/design/original",{data:blank})).status()).toBe(400);
    const red=await sharp({create:{width:80,height:80,channels:3,background:"#ff0000"}}).jpeg().toBuffer();
    expect((await api.post("/api/design/original",{data:red})).status()).toBe(201);
    const first=randomUUID();
    const print={uid:"leaf",variantId:"h_prints_1",view:"back",name:"Принт",price:0,image:"/gb-constructor/decorations/prints/1.webp",
      widthCm:20,heightCm:14,x:400,y:400,scale:2.2,rotation:0};
    const input={requestId:first,status:"draft",name:"Тест правок",productId:8,draft:{activeView:"back",canvasPixelSize:{width:800,height:800},
      modelBounds:{x:60,y:10,width:680,height:780},customization:{kind:"constructor",selectedSize:"M",selectedColor:"Черный",
      modelImages:{front:"/gb-constructor/models/slim-front.jpeg",back:"/gb-constructor/models/slim-back.jpeg"},
      canvas:{widthCm:80,heightCm:80},garment:{widthCm:68,heightCm:78},decorations:[print],totalPrice:1}}};
    const {item}=await checked(await post(api,"partner/constructor",input));
    const endpoint="partner/items/"+item.id;
    const get=async()=>checked(await api.get("/api/"+endpoint));
    const low=await get();
    expect((await checked(await api.get("/api/partner/dashboard"))).items[0].image).toBe("/api/gb-preview/"+first+"/back");
    expect(low.issue).toContain("100 ppi");
    expect((await post(api,endpoint,{action:"publish",revision:first})).status()).toBe(409);
    expect((await order(api,low.sampleSelection)).status()).toBe(400);
    print.scale=1;
    print.view=input.draft.activeView="front";
    const good=randomUUID();
    await checked(await post(api,"partner/constructor",{...input,itemId:item.id,previousRevision:first,requestId:good}));
    // The light centre of the print must continue across the dark zip.
    const preview=await api.get("/api/gb-preview/"+good+"/front");
    expect(preview.ok()).toBe(true);
    const middle=await sharp(await preview.body()).extract({left:510,top:508,width:4,height:4}).greyscale().raw().toBuffer();
    expect(middle.reduce((sum,value)=>sum+value,0)/middle.length).toBeGreaterThan(100);
    const {order:sample}=await checked(await order(api,(await get()).sampleSelection));
    await checked(await post(api,"orders/"+sample.id+"/pay"));
    // Receipt is a fixture here. The other scenario covers every step up to and including handover.
    db.prepare("UPDATE order_fulfillment SET stage='delivered' WHERE order_id=?").run(sample.id);
    const changes={action:"changes",comment:"Хочу сместить рисунок выше",revision:good};
    await checked(await post(api,endpoint,changes));
    expect((await post(api,endpoint,changes)).status()).toBe(409);
    expect(db.prepare("SELECT count(*) n FROM support_tickets WHERE owner_id=? AND order_id=? AND message LIKE ?")
      .get(author,sample.id,"%"+changes.comment)?.n).toBe(1);
    expect((await post(api,endpoint,{action:"publish",revision:good})).status()).toBe(409);
    print.y=387;
    const revision=randomUUID();
    await checked(await post(api,"partner/constructor",{...input,itemId:item.id,previousRevision:good,requestId:revision}));
    const revised=await get();
    expect(revised.earlier).toBe(sample.id);
    expect(revised.sample).toBeUndefined();
    expect((await post(api,endpoint,{action:"approve",revision})).status()).toBe(409);
    expect((await checked(await post(api,endpoint,{action:"publish",revision}))).published).toBe(true);
  } finally {db.close();}
});

test("Далее открывает настройки с реальной ценой образца, повторное сохранение не меняет версию", async ({ page }) => {
  await page.request.get("/api/customer");
  const db = testDatabase();
  try { await account(db, page.context()); } finally { db.close(); }
  await page.goto("/constructor?mode=partner");
  await page.getByRole("button", { name: /^Основа/ }).click();
  const picker = page.getByRole("region", {name:"Выбор основы"});
  await picker.getByText("Приталенное худи на молнии").click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole("button", {name: "ДАЛЕЕ", exact: true})).toBeDisabled();
  await chooseSize(page);
  await page.getByRole("button", {name: "ДАЛЕЕ", exact: true}).click();
  const panel = page.locator("[data-publication]");
  await panel.getByRole("button", {name:/^Описание/}).click();
  const description = panel.getByRole("dialog", {name:"Описание"});
  await description.getByRole("textbox").fill("Плотное худи с вышивкой на рукаве");
  for (const height of [844, 390, 844]) {
    await page.setViewportSize({width:390,height});
    await expect.poll(async () => {
      const box = (await description.boundingBox())!;
      return Math.abs(box.y + box.height / 2 - height / 2);
    }).toBeLessThan(2);
    await expect(description.getByRole("textbox")).toBeFocused();
    await expect(description.getByRole("button", {name:"Сохранить"})).toBeInViewport({ratio:1});
  }
  await description.getByRole("button", {name:"Сохранить"}).click();
  await expect(panel.getByText("Плотное худи с вышивкой на рукаве")).toBeVisible();
  await panel.getByRole("button", {name:/^Название/}).click();
  await panel.getByRole("textbox").fill("Север");
  await panel.getByRole("dialog").getByRole("button", {name:"Сохранить"}).click();
  await expect(panel.getByRole("button", {name:/Название · Север/})).toBeEnabled();
  const id = new URL(page.url()).searchParams.get("item");
  const endpoint = "partner/items/" + id;
  const release = await checked(await page.request.get("/api/" + endpoint));
  expect(release).toMatchObject({cost:3900, samplePrice:3510, settings:{name:"Север",price:3900}});
  const update = {action:"settings",revision:release.revision,...release.settings};
  expect((await post(page.request, endpoint, {...update, price:3899})).status()).toBe(400);
  expect((await post(page.request, endpoint, {...update, edition:0})).status()).toBe(400);
  expect((await post(page.request, endpoint, {...update, revision:randomUUID()})).status()).toBe(409);
  await expect(panel.getByRole("button", {name:"Опубликовать"})).toBeEnabled();
  await panel.getByRole("button", {name:"К макету"}).click();
  await page.getByRole("button", {name:"ДАЛЕЕ", exact:true}).click();
  await expect(panel.getByRole("button", {name:/Название · Север/})).toBeEnabled();
  await panel.getByRole("button", {name:/Заказать образец/}).click();
  await expect(page).toHaveURL(/checkout\?sample=/);
  await expect(page.getByRole("heading", {name:/Образец · Север/})).toBeVisible();
  const sample = await checked(await order(page.request, release.sampleSelection));
  expect(sample.order.items[0].price).toBe(3510);
  expect((await checked(await page.request.get("/api/" + endpoint))).revision).toBe(release.revision);
});
