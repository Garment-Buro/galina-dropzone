const {chromium,expect}=require("@playwright/test");const sharp=require("sharp"),assert=require("node:assert/strict"),os=require("os"),path=require("path");
(async()=>{const browser=await chromium.launch({channel:"msedge",headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});try{
for(const [width,height] of [[390,844],[320,640]]){
const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
let errors=[];page.on("pageerror",e=>errors.push(String(e)));
await page.goto(process.env.K52_EDITOR_URL || "http://127.0.0.1:33659/constructor?mode=partner&productId=6&preview=k52",{waitUntil:"domcontentloaded",timeout:60000});
if(new URL(page.url()).searchParams.has("chooseBlank")){const root=page.locator("#constructor-patterns");await root.locator("[data-empty-base] button").tap();await root.locator("[data-base-gallery] label[class*=\"_fit__\"]").first().tap();await root.locator("[data-base-choice]").tap();}
const e=page.locator("#constructor-patterns"),sheet=e.locator("#k52-bottom-sheet"),catalog=e.getByRole("button",{name:"Каталог",exact:true}),place=e.getByRole("button",{name:"Расположение",exact:true});
await expect(catalog).toBeVisible({timeout:60000});
await expect(e.locator("[data-compact-prints] button").filter({hasText:"от 220 ₽"}).first()).toBeVisible();
const img=await sharp({create:{width:720,height:480,channels:4,background:{r:200,g:40,b:30,alpha:1}}}).png().toBuffer();
await e.locator('input[type=file][multiple]').setInputFiles({name:"sample-price.png",mimeType:"image/png",buffer:img});
await expect(e.getByRole("button",{name:/sample-price/}).first()).toBeVisible({timeout:30000});
const readPrice=async()=>Number((await e.locator("[data-selected-cost] span").first().innerText()).replace(/[^0-9]/g,""));
await place.tap();await expect(e.locator("[data-selected-cost]")).toBeVisible();const initial=await readPrice();
const picker=e.getByRole("button",{name:/Слои и инструменты/});await picker.tap();await page.getByRole("button",{name:/sample-price/}).last().tap();
await picker.tap();await page.getByText("Размер и положение",{exact:true}).tap();
const size=page.locator('details[class*="layerPlacement"] input[inputmode=decimal]').first();
await size.fill("2");await size.press("Enter");await page.keyboard.press("Escape");await expect.poll(readPrice).toBe(80);
await picker.tap();await page.getByText("Размер и положение",{exact:true}).tap();
await size.fill("22");await size.press("Enter");await page.keyboard.press("Escape");await expect.poll(readPrice).toBeGreaterThan(80);const changed=await readPrice();
await catalog.tap();await page.waitForTimeout(300);
const divider=e.getByRole("separator"),cdp=await page.context().newCDPSession(page),box=await divider.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
for(let i=1;i<=8;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:y-200*i/8}]});
await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await page.waitForTimeout(350);
await e.locator("[data-order-pill]").tap();const summary=e.getByRole("region",{name:"Ваш заказ"});await expect(summary).toBeVisible();
const comment=summary.getByRole("textbox",{name:"Комментарий к заказу"});
await comment.fill("Проверить расположение принта");await comment.blur();
const toggle=summary.getByRole("button",{name:/Принты/});if(await toggle.getAttribute("aria-expanded")!=="true")await toggle.tap();
await expect(summary.getByText(/sample-price/)).toBeVisible();assert.ok((await summary.innerText()).includes(changed+" ₽"));
console.log("PRICE",width,"initial",initial,"floor",80,"changed",changed,"summary",await summary.innerText());
await summary.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(os.tmpdir(),"k52-composition-"+width+".png")});
await e.getByRole("button",{name:"Дизайн",exact:true}).tap();await e.locator("[data-order-pill]").tap();await expect(comment).toHaveValue("Проверить расположение принта");assert.deepEqual(errors,[]);await page.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)})