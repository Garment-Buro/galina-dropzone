const{chromium,expect}=require("@playwright/test");const assert=require("node:assert/strict");(async()=>{const b=await chromium.launch({channel:"msedge",headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});try{for(const [width,height] of [[390,844],[390,700],[320,640]]){const p=await b.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});await p.goto(process.env.K52_EDITOR_URL||"http://127.0.0.1:33661/constructor?mode=partner&productId=6&preview=k52",{waitUntil:"domcontentloaded",timeout:60000});const e=p.locator("#constructor-patterns"),rail=e.locator("[data-compact-prints]"),sheet=e.locator("#k52-bottom-sheet"),panel=e.locator("[data-dock-scroll]").first(),cdp=await p.context().newCDPSession(p);await expect(rail).toBeVisible({timeout:60000});await p.waitForTimeout(300);
const state=()=>rail.evaluate(el=>({left:el.scrollLeft,selected:[...el.querySelectorAll("button[aria-pressed=true]")].map(b=>b.textContent)}));
const start=(x,y)=>cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
const move=(x,y)=>cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y}]});
const end=()=>cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
async function swipe(x,y,dx,dy,fast=false){await start(x,y);for(let i=1;i<=8;i++){await move(x+dx*i/8,y+dy*i/8);if(!fast)await p.waitForTimeout(24);}await end();await p.waitForTimeout(260);}
const compact=(await sheet.boundingBox()).height;
const spacing=await e.evaluate(root=>{const rail=root.querySelector("[data-compact-prints]"),footer=root.querySelector("nav").getBoundingClientRect().top,upload=rail.querySelector("button[aria-label]"),price=rail.querySelector("button:not([aria-label])>span:last-child");return {upload:footer-upload.getBoundingClientRect().bottom,price:footer-price.getBoundingClientRect().bottom};});
console.log("COMPACT",width,height,compact,spacing);assert.ok(spacing.upload>=4&&spacing.price>=4,"both upload and price fully visible");
let r=await rail.boundingBox();await swipe(r.x+r.width*.83,r.y+r.height*.45,-162,12);const a=await state();assert.ok(a.left>60&&a.selected.length===0);assert.ok(Math.abs((await sheet.boundingBox()).height-compact)<2);
await swipe(r.x+r.width*.17,r.y+r.height*.45,145,8,true);assert.ok((await state()).left<a.left-35);assert.equal((await state()).selected.length,0);
await rail.evaluate(r=>r.scrollLeft=0);await p.waitForTimeout(150);await swipe(r.x+r.width*.17,r.y+r.height*.45,140,0,true);assert.equal((await state()).selected.length,0);
const first=rail.locator("button").filter({hasText:"Принт 01"}).first();await first.tap();await expect(first).toHaveAttribute("aria-pressed","true");await first.tap();await expect(first).not.toHaveAttribute("aria-pressed","true");
r=await rail.boundingBox();await swipe(r.x+r.width*.6,r.y+r.height*.5,4,-350);await expect(e.getByRole("group",{name:"Готовые принты"})).toBeVisible();assert.ok((await sheet.boundingBox()).height>compact+65);
await panel.evaluate(el=>el.scrollTop=0);await p.waitForTimeout(100);
const grid=e.getByRole("group",{name:"Готовые принты"});
const visibleCard=()=>grid.evaluate(el=>{const sc=el.closest("[data-dock-scroll]"),r=sc.getBoundingClientRect();for(const b of el.querySelectorAll("button")){const q=b.getBoundingClientRect(),low=Math.max(q.top+2,r.top+51),high=Math.min(q.bottom-2,r.bottom-3),x=q.x+q.width/2;if(high-low>8){const y=(low+high)/2;if(b.contains(document.elementFromPoint(x,y)))return {x,y};}}throw Error("no visible card");});
const count=()=>grid.locator("button[aria-pressed=true]").count();
let v=await visibleCard(),scroll=await panel.evaluate(el=>el.scrollTop);
await swipe(v.x,v.y,8,-130);let next=await panel.evaluate(el=>el.scrollTop);assert.ok(next>scroll+50,"vertical swipe over a print scrolls expanded catalog");assert.equal(await count(),0);
v=await visibleCard();await swipe(v.x,v.y,5,75,true);assert.ok(await panel.evaluate(el=>el.scrollTop)<next-30);assert.equal(await count(),0);
v=await visibleCard();await p.touchscreen.tap(v.x,v.y);await expect.poll(count).toBe(1);const selected=await grid.locator("button[aria-pressed=true]").innerText();
await swipe(v.x,v.y,0,-80);assert.equal(await count(),1);assert.equal(await grid.locator("button[aria-pressed=true]").innerText(),selected);
console.log("PASS",width,height,"compact margins, horizontal and vertical swipe, exact tap",spacing);await p.close();}}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)})