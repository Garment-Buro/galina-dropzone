const{chromium,expect}=require("@playwright/test");const sharp=require("sharp"),assert=require("node:assert/strict"),path=require("path"),os=require("os");
(async()=>{const browser=await chromium.launch({channel:"msedge",headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});try{
for(const [width,height] of [[390,844],[320,640]]){
const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
let errors=[];page.on("pageerror",e=>errors.push(String(e)));
await page.goto(process.env.K52_EDITOR_URL || "http://127.0.0.1:33661/constructor?mode=partner&productId=6&preview=k52",{waitUntil:"domcontentloaded",timeout:60000});
const e=page.locator("#constructor-patterns"),sheet=e.locator("#k52-bottom-sheet"),divider=e.getByRole("separator"),cdp=await page.context().newCDPSession(page),panel=e.locator("[data-dock-scroll]").first();
await expect(divider).toBeVisible({timeout:60000});await page.waitForTimeout(600);
const snap=()=>e.evaluate(root=>{const s=root.querySelector("#k52-bottom-sheet"),c=root.querySelector("#k52-model-preview canvas"),v=c.parentElement,nav=root.querySelector("nav"),sc=root.querySelector("[data-dock-scroll]");return {height:s.getBoundingClientRect().height,preview:v.clientHeight,canvas:[c.width,c.height],scale:Number(c.style.getPropertyValue("--k52-frame-scale"))||1,frozen:!!c.dataset.frozenFrame,scroll:sc.scrollTop,footer:nav.getBoundingClientRect().top,top:s.getBoundingClientRect().top};});
const touch=async(type,x,y)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"||type==="touchCancel"?[]:[{x,y}]});
async function swipe(x,y,to,{release=true}={}){await touch("touchStart",x,y);for(let i=1;i<=8;i++){await touch("touchMove",x,y+(to-y)*i/8);await page.waitForTimeout(25);}if(release){await touch("touchEnd",x,to);await page.waitForTimeout(300);}}
const compact=await snap(),card=e.locator("[data-compact-prints] button").nth(1),r=await card.boundingBox();
await swipe(r.x+r.width*.5,r.y+r.height*.5,Math.max(90,r.y-500));
const expanded=await snap();console.log("EXPAND CARD",width,compact,expanded);
assert.ok(expanded.height>compact.height+80,"dragging a card vertically expands dock");
assert.ok(expanded.scroll>0,"same upward swipe scrolls after expanding");
assert.equal(await card.count(),1);
// A downward drag smaller than scroll offset must scroll without resizing.
const scrollStart=await snap();const top=expanded.top+100;await swipe(width*.75,top,top+Math.min(50,scrollStart.scroll/2));
const scrolled=await snap();assert.ok(scrolled.scroll<scrollStart.scroll);assert.ok(Math.abs(scrolled.height-scrollStart.height)<2,"scroll before sheet resize");
// Check progressive sticky rows (same y position, secondary higher z).
await panel.evaluate(el=>el.scrollTop=230);await page.waitForTimeout(80);
const sticky=await panel.evaluate(el=>{const a=el.querySelector('[class*="catalogCategories"]'),b=el.querySelector('[class*="printFilters"]');return {a:a.getBoundingClientRect().top,b:b.getBoundingClientRect().top,z1:+getComputedStyle(a).zIndex,z2:+getComputedStyle(b).zIndex};});
console.log("STICKY",width,sticky);assert.ok(Math.abs(sticky.a-sticky.b)<2&&sticky.z2>sticky.z1,"secondary categories replace primary at top");
await panel.evaluate(el=>el.scrollTop=0);
const before=await snap(),db=await divider.boundingBox();const x=db.x+db.width/2,y=db.y+db.height/2;
await touch("touchStart",x,y);await touch("touchMove",x,y+Math.min(110,(before.footer-y)/3));await page.waitForTimeout(160);
const moving=await snap();console.log("MOVING",width,before,moving);assert.ok(moving.frozen&&moving.scale>1.05);assert.deepEqual(moving.canvas,before.canvas);
await touch("touchMove",x,before.footer-70);await page.waitForTimeout(160);const limited=await snap();
assert.ok(limited.height>=compact.height-2,"cannot shrink smaller than compact cards");
await touch("touchEnd",x,before.footer-70);await page.waitForTimeout(350);const rest=await snap();assert.ok(Math.abs(limited.height-rest.height)<2);assert.ok(!rest.frozen);await expect(sheet).toBeVisible();
const db2=await divider.boundingBox();await swipe(db2.x+db2.width/2,db2.y+db2.height/2,rest.footer-8);await expect(sheet).toBeHidden({timeout:4000});
await e.getByRole("button",{name:"Дизайн",exact:true}).tap();await expect(sheet).toBeVisible();await page.waitForTimeout(350);
const png=await sharp({create:{width:720,height:480,channels:4,background:{r:220,g:40,b:30,alpha:1}}}).png().toBuffer();
await e.locator('input[type=file][multiple]').setInputFiles({name:"gesture-photo.png",mimeType:"image/png",buffer:png});
const del=e.getByRole("button",{name:"Удалить фото gesture-photo"});await expect(del).toBeVisible({timeout:30000});
await e.getByRole("button",{name:"Расположение",exact:true}).tap();
const picker=e.getByRole("button",{name:/Слои и инструменты/});await picker.tap();await page.getByRole("button",{name:/gesture-photo/}).last().tap();
await e.getByRole("button",{name:"Настройки принта",exact:true}).tap();
const dialog=e.getByRole("region",{name:"Редактирование принта"});
await expect(dialog).toBeVisible({timeout:30000});
await dialog.getByRole("group",{name:"Инструменты принта"}).getByRole("button",{name:"Удалить фон",exact:true}).tap();
await dialog.getByRole("button",{name:"Вручную",exact:true}).tap();
await expect(dialog.locator("[data-manual-hint]")).toBeVisible();await page.screenshot({path:path.join(os.tmpdir(),"k52-hint-"+width+".png")});
const canvas=dialog.locator("canvas"),box=await canvas.boundingBox();await page.touchscreen.tap(box.x+box.width*.5,box.y+box.height*.5);await expect(dialog.locator("[data-manual-hint]")).toHaveCount(0);
await dialog.getByRole("button",{name:"Отменить действие"}).tap();
await dialog.getByRole("button",{name:"Текстуры",exact:true}).tap();
const presets=dialog.getByRole("group",{name:"Текстуры принта"});await presets.getByRole("button",{name:"Трещины",exact:true}).tap();await expect(presets).toHaveAttribute("aria-busy","false",{timeout:30000});
const alpha=()=>canvas.evaluate(c=>{const d=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let hash=0;for(let i=3;i<d.length;i+=4)hash=(Math.imul(hash,31)+d[i])|0;return hash});
const original=await alpha();await dialog.getByRole("slider",{name:"Размер текстуры"}).press("End");await expect.poll(alpha,{timeout:30000}).not.toBe(original);await expect(presets).toHaveAttribute("aria-busy","false");
await page.screenshot({path:path.join(os.tmpdir(),"k52-texture-size-"+width+".png")});
await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();await e.getByRole("button",{name:"Каталог",exact:true}).tap();await expect(del).toBeVisible();await del.tap();await expect(del).toHaveCount(0);
await e.getByRole("button",{name:"Расположение",exact:true}).tap();await expect(e.locator("[data-selected-cost]")).toHaveCount(0);
assert.deepEqual(errors,[]);console.log("PASS",width,"native drag, scroll transfer, sticky, minimum, live projection, texture size, delete");await page.close();
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)})