const {chromium,expect}=require("@playwright/test");
const sharp=require("sharp");
const assert=require("node:assert/strict");
const path=require("node:path"),os=require("node:os"),fs=require("node:fs");
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),"k52-print-editor-check-"));
 const errors=[];
 try{
 for(const [width,height] of [[390,844],[320,640]]){
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  page.on("pageerror",e=>errors.push(String(e)));
  await page.goto(process.env.K52_EDITOR_URL || "http://127.0.0.1:33645/constructor?mode=partner&productId=6&preview=k52",{waitUntil:"domcontentloaded",timeout:60000});
  const editor=page.locator("#constructor-patterns");
  await expect(editor).toBeVisible({timeout:60000});
  await expect(editor.getByRole("button",{name:"Расположение",exact:true})).toBeVisible({timeout:60000});
  const input=editor.locator('input[type=file][multiple]');
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="3600" height="2400" viewBox="0 0 2400 1600"><rect width="2400" height="1600" fill="#ffffff"/><rect x="400" y="350" width="1600" height="900" rx="60" fill="#d23e35"/><circle cx="1200" cy="800" r="220" fill="white"/></svg>');
  const buffer=await sharp(svg).png().toBuffer();
  await input.setInputFiles({name:"sample-editor.png",mimeType:"image/png",buffer});
  await expect(editor.getByRole("button",{name:/sample-editor/})).toBeVisible({timeout:30000});
  await editor.getByRole("button",{name:"Расположение",exact:true}).tap();
  const layerPicker=editor.getByRole("button",{name:/Слои и инструменты/});
  await layerPicker.tap();
  await page.getByRole("button",{name:/sample-editor/}).last().tap();
  const settings=editor.getByRole("button",{name:"Настройки принта",exact:true});
  await expect(settings).toBeVisible();
  await expect(settings.locator("i")).toHaveAttribute("data-level","good");
  const cross=editor.locator("[data-delete-print]");
  await expect(cross).toBeVisible();
  const divider=editor.getByRole("separator",{name:"Высота 3D и лекал"});
  const dock=editor.locator("#k52-bottom-sheet");
  const cdp=await page.context().newCDPSession(page);
  async function dragDivider(toY){
    const r=await divider.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
    for(let i=1;i<=5;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:y+(toY-y)*i/5}]});
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await page.waitForTimeout(100);
  }
  const dividerBox=await divider.boundingBox();
  await dragDivider(dividerBox.y-130);
  const expanded=await dock.boundingBox();
  await editor.getByRole("button",{name:"Каталог",exact:true}).tap();
  const catalogue=await dock.boundingBox();
  assert.ok(Math.abs(expanded.height-catalogue.height)<2,"expanded height remains when switching to catalog");
  await editor.getByRole("button",{name:"Расположение",exact:true}).tap();
  assert.ok(Math.abs((await dock.boundingBox()).height-expanded.height)<2,"expanded height remains after returning");
  await divider.tap();
  await expect(dock).toBeVisible();
  // Find the synthetic red print on the actual drawn pattern canvas, then drag it with touch.
  const boardCanvas=editor.locator('canvas[class*="PatternWorkspace_board__"]');
  const printBox=await boardCanvas.evaluate(c=>{
    const d=c.getContext("2d").getImageData(0,0,c.width,c.height).data;
    let left=c.width,right=0,top=c.height,bottom=0;
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
      const i=(y*c.width+x)*4;
      if(d[i]>150&&d[i]>2*d[i+1]&&d[i]>2*d[i+2]){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    }
    const r=c.getBoundingClientRect();
    return {x:r.x+(left+right)/2*r.width/c.width,y:r.y+(top+bottom)/2*r.height/c.height,w:(right-left)*r.width/c.width};
  });
  assert.ok(printBox.w>=20,"visible red print is enlarged");
  const oldCross=await cross.boundingBox();
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:printBox.x,y:printBox.y}]});
  for(let i=1;i<=5;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:printBox.x-i*2.5,y:printBox.y+i*2}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await page.waitForTimeout(120);
  const movedCross=await cross.boundingBox();
  assert.ok(Math.hypot(movedCross.x-oldCross.x,movedCross.y-oldCross.y)>5,"touch drag moves print, not dock");
  assert.ok(Math.abs((await dock.boundingBox()).height-expanded.height)<2,"print drag does not resize dock");
  console.log("TOUCH PRINT",width,printBox.w.toFixed(1),"px red art, moved");
  await page.screenshot({path:path.join(folder,"entry-"+width+".png")});
  const motionModel=page.locator("#k52-model-preview");
  const initialModel=await motionModel.boundingBox();
  await page.evaluate(()=>{
    window.__k52Motion=[];
    let start;
    let began=0;
    const collect=t=>{
      if(t-began>1500)return;
      const region=document.querySelector('[aria-label="Редактирование принта"]');
      const model=document.querySelector("#k52-model-preview");
      if(region && model){
         start??=t;
         const panel=region.parentElement, transform=getComputedStyle(panel).transform;
         const x=transform==="none"?0:new DOMMatrixReadOnly(transform).m41;
         window.__k52Motion.push({t,x,h:model.getBoundingClientRect().height});
         if(t-start>400)return;
      }
      requestAnimationFrame(collect);
    };
    document.querySelector("[data-print-editor]").addEventListener("click",()=>{began=performance.now();requestAnimationFrame(collect);},{once:true,capture:true});
  });
  await settings.tap({timeout:60000});
  await page.waitForTimeout(475);
  const samples=await page.evaluate(()=>window.__k52Motion);
  assert.ok(samples.length>=3,"motion samples");
  const dx=samples.map(s=>s.x);
  assert.ok(dx.every(x=>x>=-0.5),"no negative overshoot");
  assert.ok(dx.every((x,i)=>i===0||x<=dx[i-1]+0.5),"monotonic entry");
  assert.ok(Math.abs(dx.at(-1))<0.5,"settles at zero");
  assert.ok(samples.every(s=>s.h>=100),"garment stays visible during entry");
  console.log("MOTION PASS",width,samples.length,"monotonic, no overshoot, garment visible");
  const dialog=page.getByRole("region",{name:"Редактирование принта"});
  await expect(dialog).toBeVisible();
  const model=page.locator("#k52-model-preview");
  const modelBox=await model.boundingBox(), editorBox=await dialog.boundingBox();
  assert.ok(modelBox&&editorBox&&modelBox.y+modelBox.height<=editorBox.y+2,"editor must not overlap garment");
  await expect(page.getByRole("dialog",{name:"Редактирование принта"})).toHaveCount(0);
  await page.screenshot({path:path.join(folder,"inline-start-"+width+".png")});

  await expect(dialog.getByRole("button",{name:"Размер и положение",exact:true})).toHaveCount(0);
  await expect(dialog.getByText("Чёткость достаточная",{exact:true})).toBeVisible();
  const canvas=dialog.locator("canvas");
  const alpha=(x,y)=>canvas.evaluate((c,p)=>c.getContext("2d").getImageData(Math.round(c.width*p[0]),Math.round(c.height*p[1]),1,1).data[3],[x,y]);
  assert.equal(await alpha(.02,.02),255);
  await page.waitForTimeout(700);
  const modelBefore=await model.screenshot();
  await dialog.getByRole("button",{name:"Автофон"}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
  assert.equal(await alpha(.5,.5),255,"interior white must stay");
  await page.waitForTimeout(700);
  const modelAfter=await model.screenshot();
  const rawBefore=await sharp(modelBefore).removeAlpha().raw().toBuffer(),rawAfter=await sharp(modelAfter).removeAlpha().raw().toBuffer();
  assert.equal(rawBefore.length,rawAfter.length);
  let changedPixels=0;
  for(let i=0;i<rawBefore.length;i+=3)if(Math.abs(rawBefore[i]-rawAfter[i])+Math.abs(rawBefore[i+1]-rawAfter[i+1])+Math.abs(rawBefore[i+2]-rawAfter[i+2])>50)changedPixels++;
  assert.ok(changedPixels>20,"3D model must change before Apply");
  console.log("LIVE 3D changed pixels before Apply",width,changedPixels);

  await expect(dialog.getByRole("button",{name:"До",exact:true})).toHaveCount(0);
  await expect(dialog.getByRole("button",{name:"После",exact:true})).toHaveCount(0);
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(255);
  await dialog.getByRole("button",{name:"Повторить действие"}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
  await page.screenshot({path:path.join(folder,"editor-"+width+".png")});
  await dialog.getByRole("button",{name:"Ластик",exact:true}).tap();
  const b=await canvas.boundingBox();
  await page.touchscreen.tap(b.x+b.width*.5,b.y+b.height*.5);
  await expect.poll(()=>alpha(.5,.5)).toBeLessThan(255);
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(()=>alpha(.5,.5)).toBe(255);
  const previewSize=await canvas.boundingBox();
  await dialog.getByRole("button",{name:"Дополнительные настройки"}).tap();
  const afterExpand=await canvas.boundingBox();
  assert.ok(Math.abs(afterExpand.width-previewSize.width)<2 && Math.abs(afterExpand.height-previewSize.height)<2,"canvas stays stable when expanding advanced controls");
  await expect(dialog.getByRole("button",{name:"Удалить область по цвету"})).toBeVisible();
  await dialog.getByRole("button",{name:"Применить"}).tap();
  await expect(dialog).toHaveCount(0);
  // Reopen and verify the applied mask and original were preserved.
  await settings.tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
  await dialog.getByRole("button",{name:"Восстановить исходник"}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(255);
  await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();
  await expect(dialog).toHaveCount(0);
  await page.screenshot({path:path.join(folder,"workspace-"+width+".png")});
  // Numeric geometry is now in the existing Layers panel.
  await layerPicker.tap();
  await page.getByText("Размер и положение",{exact:true}).tap();
  const size=page.locator('details[class*="layerPlacement"] input[inputmode=decimal]').first();
  await size.fill("80");await size.press("Enter");
  await page.keyboard.press("Escape");
  await settings.tap({timeout:60000});
  await expect(dialog.locator("[data-print-quality=bad]")).toBeVisible();
  await dialog.getByRole("button",{name:"Уменьшить",exact:true}).tap();
  await expect(dialog.locator("[data-print-quality=good]")).toBeVisible();
  await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();

  await expect(cross).toBeVisible();
  await cross.tap();
  await expect(settings).toHaveCount(0);
  await expect(cross).toBeHidden();
  const nav=editor.locator("nav");
  const footer=(await nav.boundingBox()).y;
  const from=await divider.boundingBox();
  await dragDivider(Math.min(footer-75,from.y+165));
  await expect(dock).toBeVisible();
  await dragDivider(footer-10);
  await expect(dock).toBeHidden();
  await editor.getByRole("button",{name:"Дизайн",exact:true}).tap();
  await expect(dock).toBeVisible();
  console.log("PASS",width,height,"shared dock, near-footer dismissal, cross, expanded editor, live 3D, undo/redo, alpha, DPI");
  await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log("SCREENSHOTS",folder);
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
