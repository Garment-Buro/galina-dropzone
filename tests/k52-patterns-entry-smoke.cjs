const {chromium,expect}=require("@playwright/test");
(async()=>{ const b=await chromium.launch({channel:"msedge",headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]}); try {
 const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
 const url="http://127.0.0.1:33657/constructor?mode=partner&productId=6";
 await ctx.route("**/*",route=>new URL(route.request().url()).origin===new URL(url).origin ? route.continue() : route.abort());
 const p=await ctx.newPage(); const r=await p.goto(url,{timeout:60000});
 const onboarding=p.locator('dialog[aria-labelledby="constructor-tour-title"]');
 await onboarding.waitFor({state:"visible",timeout:6000}).catch(()=>{}); if(await onboarding.isVisible()){ await onboarding.locator("button[class*=close]").click(); await expect(onboarding).toBeHidden(); }
 const entry=p.getByRole("button",{name:"Лекала",exact:true});
 await expect(entry).toBeVisible({timeout:20000}); await entry.click({timeout:8000});
 await p.getByRole("navigation").getByRole("button",{name:"Посадка",exact:true}).click();
 await expect(p.getByRole("slider",{name:"Длина",exact:true})).toBeVisible();
 await expect(p.getByRole("slider",{name:"Ширина",exact:true})).toBeVisible();
 const model=p.getByRole("region",{name:"Примерка К52",exact:true});
 await expect(model.getByRole("button",{name:"Показать спинку",exact:true})).toBeVisible({timeout:25000});
 const len=p.getByRole("slider",{name:"Длина",exact:true});
 const request=p.waitForResponse(response=>response.ok()&&new URL(response.url()).searchParams.get("lengthMm")==="50");
 await len.press("End"); const res=await (await request).json();if(res.dimensions.lengthMm!==50)throw Error("wrong delta");
 console.log("Normal product → Patterns → Industrial Fit → 3D ready → length +50:",r.status(),url);
 }finally{await b.close().catch(()=>{})} })().catch(e=>{console.error(e);process.exit(1)})
