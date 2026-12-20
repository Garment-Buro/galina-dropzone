const {chromium,expect}=require("@playwright/test");
const sharp=require("sharp"), assert=require("node:assert/strict");
const fs=require("node:fs");fs.mkdirSync("screens",{recursive:true});const base="http://127.0.0.1:33657";
async function silhouette(canvas){
 const {data,info}=await sharp(await canvas.screenshot({style:"section:has(> canvas[aria-label^='3D-']) {background:#fff!important} section:has(> canvas[aria-label^='3D-'])::before, section:has(> canvas[aria-label^='3D-'])::after {display:none!important} canvas[aria-label^='3D-'] {filter:none!important}"})).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const {width:w,height:h}=info;let top=h,bottom=0;
 const widths=[];
 for(let y=5;y<h-5;y++){
   let cnt=0, left=w,right=0;for(let x=Math.floor(w*.17);x<w*.83;x++){
     const i=(y*w+x)*3;
     if(data[i]<60&&data[i+1]<60&&data[i+2]<60){cnt++;left=Math.min(left,x);right=Math.max(right,x)}
   }
   if(cnt>w*.072){top=Math.min(top,y);bottom=y;}
   if(y>h*.55&&y<h*.76&&cnt>w*.10)widths.push(right-left);
 }
 return {top,bottom,width:widths.reduce((a,b)=>a+b,0)/widths.length,widths:widths.length,w,h};
}
(async()=>{const browser=await chromium.launch({channel:"msedge",headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});try{
for(const [w,h] of [[390,844],[320,640]]){
 const p=await browser.newPage({viewport:{width:w,height:h},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:"reduce"});
 const errs=[];p.on("pageerror",e=>errs.push(e.message));
 await p.goto(base+"/constructor?mode=partner&productId=6&preview=k52",{timeout:90000});
 const fit=p.getByRole("navigation").getByRole("button",{name:"Посадка",exact:true});
 await fit.tap(); const panel=p.getByRole("region",{name:"Посадка К52",exact:true});
 const length=panel.getByRole("slider",{name:"Длина",exact:true}),width=panel.getByRole("slider",{name:"Ширина",exact:true});
 const model=p.getByRole("region",{name:"Примерка К52",exact:true});
 const canvas=model.locator("canvas:visible").first();
 await expect(length).toHaveValue("0");await expect(width).toHaveValue("0");
 await expect(model.getByRole("button",{name:"Показать спинку",exact:true})).toBeVisible({timeout:30000});
 await expect.poll(async()=> (await silhouette(canvas)).widths).toBeGreaterThan(0);
 await p.waitForTimeout(500);
 const a=await silhouette(canvas);
 await p.screenshot({path:"screens/fit-before-"+w+".png",animations:"disabled"});
 const lReq=p.waitForResponse(r=>r.ok()&&new URL(r.url()).searchParams.get("lengthMm")==="50");
 await length.press("End");const l=await (await lReq).json();
 await expect.poll(async()=> (await silhouette(canvas)).bottom).toBeGreaterThan(a.bottom+2);
 const b=await silhouette(canvas);
 assert(Math.abs(a.top-b.top)<=1,"Hood reference moved on length");
 await p.screenshot({path:"screens/fit-length-"+w+".png",animations:"disabled"});
 const wReq=p.waitForResponse(r=>r.ok()&&new URL(r.url()).searchParams.get("widthMm")==="45");
 await width.press("End");const duo=await (await wReq).json();
 await expect.poll(async()=> (await silhouette(canvas)).width).toBeGreaterThan(b.width+2);
 const c=await silhouette(canvas);
 assert(Math.abs(b.top-c.top)<=1,"Hood reference moved on width");
 assert(Math.abs(b.bottom-c.bottom)<=2,"Hem height moved on width");
 assert.equal(duo.dimensions.lengthMm,50);assert.equal(duo.dimensions.widthMm,45);
 assert.notEqual(l.calculationId,duo.calculationId);
 const q=new URLSearchParams({lengthMm:"50",widthMm:"45",format:"dxf",calculationId:duo.calculationId});
 const dxf=await p.request.get(base+"/api/k52/pattern?"+q);
 assert(dxf.ok());assert.match(await dxf.text(),/back_seam[\s\S]+EOF/);
 await p.screenshot({path:"screens/fit-after-"+w+".png",animations:"disabled"});
 assert.deepEqual(errs,[]);console.log(JSON.stringify({w,h,a,b,c,length:duo.dimensions.lengthMm,width:duo.dimensions.widthMm,confirmedDXF:true}));
 await p.close();
}
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)})
