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
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="3600" height="2400" viewBox="0 0 2400 1600"><rect width="2400" height="1600" fill="#ffffff"/><rect x="400" y="350" width="1600" height="900" rx="60" fill="#d23e35"/><rect x="1500" y="350" width="500" height="900" fill="#a13e35"/><circle cx="1200" cy="800" r="220" fill="white"/></svg>');
  const buffer=await sharp(svg).png().toBuffer();
  await input.setInputFiles({name:"sample-editor.png",mimeType:"image/png",buffer});
  await expect(editor.getByRole("button",{name:/sample-editor/}).first()).toBeVisible({timeout:30000});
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
    const modelCanvas=editor.locator("#k52-model-preview canvas");
    const initial=await modelCanvas.evaluate(c=>[c.width,c.height]);
    for(let i=1;i<=5;i++){
      await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:y+(toY-y)*i/5}]});
      await page.waitForTimeout(17);
      assert.deepEqual(await modelCanvas.evaluate(c=>[c.width,c.height]),initial,"no WebGL buffer resize during drag");
    }
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await page.waitForTimeout(250);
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
  const backgroundTool=dialog.getByRole("group",{name:"Инструменты принта"}).getByRole("button",{name:"Удалить фон",exact:true});
  await backgroundTool.tap();
  await expect(dialog.locator("[data-auto-confirm]")).toBeVisible();
  assert.equal(await alpha(.02,.02),255,"opening auto tool is not an edit");
  await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();
  await expect(dialog).toHaveCount(0);
  await settings.tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(255);
  await backgroundTool.tap();
  await dialog.locator("[data-auto-confirm]").tap();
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
  await page.waitForTimeout(380);
  await canvas.scrollIntoViewIfNeeded();
  const b=await canvas.boundingBox();
  await page.touchscreen.tap(b.x+b.width*.5,b.y+b.height*.5);
  await expect.poll(()=>alpha(.5,.5)).toBeLessThan(255);
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(()=>alpha(.5,.5)).toBe(255);
  await expect(dialog.getByRole("slider",{name:"Размер кисти"})).toBeVisible();
  await expect(dialog.getByRole("slider",{name:"Чёткость края"})).toHaveCount(0);
  // Pinch while eraser is active. The mask must not change.
  await canvas.scrollIntoViewIfNeeded();
  const z=await canvas.boundingBox(),cx=z.x+z.width*.5,cy=z.y+z.height*.5;
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:cx-20,y:cy,id:1}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:cx-20,y:cy,id:1},{x:cx+20,y:cy,id:2}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:cx-42,y:cy,id:1},{x:cx+42,y:cy,id:2}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await expect.poll(async()=> (await canvas.boundingBox()).width).toBeGreaterThan(z.width*1.5);
  assert.equal(await alpha(.5,.5),255,"pinch must not erase");
  await expect(dialog.getByRole("button",{name:"Сбросить масштаб"})).toHaveCount(0);
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:cx-42,y:cy,id:1}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:cx-42,y:cy,id:1},{x:cx+42,y:cy,id:2}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:cx-20,y:cy,id:1},{x:cx+20,y:cy,id:2}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await expect.poll(async()=>Math.abs((await canvas.boundingBox()).width-z.width)).toBeLessThan(3);

  // Restore part of a previously removed background, then remove that color again.
  await dialog.getByRole("group",{name:"Инструменты принта"}).getByRole("button",{name:"Вернуть",exact:true}).tap();
  await page.waitForTimeout(300);
  await canvas.scrollIntoViewIfNeeded();
  const r0=await canvas.boundingBox();
  await page.touchscreen.tap(r0.x+r0.width*.1,r0.y+r0.height*.55);
  await expect.poll(()=>alpha(.1,.55)).toBeGreaterThan(0);
  await backgroundTool.tap();
  await dialog.getByRole("button",{name:"Вручную",exact:true}).tap();
  await expect(dialog.getByRole("slider",{name:"Диапазон цвета"})).toBeVisible();
  const scrollBody=dialog.locator('[class*="inlineBody"]');
  await scrollBody.evaluate(e=>e.scrollTop=0);
  const scrollStage=await dialog.locator("[data-print-stage]").boundingBox();
  const sx=scrollStage.x+scrollStage.width*.5,sy=scrollStage.y+scrollStage.height*.65;
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:sx,y:sy}]});
  for(let i=1;i<=5;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:sx,y:sy-i*15}]});
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await expect.poll(()=>scrollBody.evaluate(e=>e.scrollTop)).toBeGreaterThan(20);
  assert.ok(await alpha(.1,.55)>0,"scroll does not alter mask");
  await canvas.scrollIntoViewIfNeeded();
  const r1=await canvas.boundingBox();
  await page.touchscreen.tap(r1.x+r1.width*.1,r1.y+r1.height*.55);
  await expect.poll(()=>alpha(.1,.55)).toBe(0);
  await expect(dialog.getByRole("slider",{name:"Диапазон цвета"})).toBeVisible();
  // Undo the last cut, then redo it; repeat color mode still works after restoring.
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(()=>alpha(.1,.55)).toBeGreaterThan(0);
  await dialog.getByRole("button",{name:"Повторить действие"}).tap();
  await expect.poll(()=>alpha(.1,.55)).toBe(0);
  await page.waitForTimeout(380);
  await page.screenshot({path:path.join(folder,"context-"+width+".png")});
  await expect(dialog.getByRole("slider",{name:"Диапазон цвета"})).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const art=await canvas.boundingBox();
  await page.touchscreen.tap(art.x+art.width*.28,art.y+art.height*.42);
  await expect.poll(()=>alpha(.28,.42)).toBe(0);
  await expect.poll(()=>alpha(.73,.42)).toBeLessThan(255);
  await expect(dialog.getByRole("slider",{name:"Диапазон цвета"})).toBeVisible();
  await page.waitForTimeout(380);
  await page.screenshot({path:path.join(folder,"adjustment-"+width+".png")});
  await expect(dialog.getByRole("slider",{name:"Чёткость края"})).toHaveCount(0);
  await expect(dialog.getByRole("slider",{name:"Сила удаления"})).toHaveCount(0);
  const tolerance=dialog.getByRole("slider",{name:"Диапазон цвета"});
  await expect(tolerance).toBeEnabled();
  await tolerance.press("Home");
  await expect.poll(()=>alpha(.73,.42)).toBe(255);
  await tolerance.press("End");
  await expect.poll(()=>alpha(.73,.42)).toBe(0);
  assert.equal(await alpha(.28,.42),0,"the chosen color is completely removed");
  // One undo restores the entire color operation, not a single slider tick.
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(()=>alpha(.28,.42)).toBe(255);
  await expect.poll(()=>alpha(.73,.42)).toBe(255);
  await dialog.getByRole("button",{name:"Повторить действие"}).tap();
  await expect.poll(()=>alpha(.28,.42)).toBe(0);
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(()=>alpha(.28,.42)).toBe(255);
  await page.screenshot({path:path.join(folder,"color-"+width+".png")});
  const opaquePixels=()=>canvas.evaluate(c=>{const data=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let total=0;for(let i=3;i<data.length;i+=4)if(data[i]>0)total++;return total});
  const textureBase=await opaquePixels();
  await dialog.getByRole("button",{name:"Текстуры",exact:true}).tap();
  const presets=dialog.getByRole("group",{name:"Текстуры принта"});
  await expect(presets.getByRole("button")).toHaveCount(5);
  for(const name of ["Выцветание","Потёртости","Трещины","Зерно"]){
    await presets.getByRole("button",{name,exact:true}).tap();
    await expect.poll(opaquePixels).toBeLessThan(textureBase);
    assert.equal(await alpha(.02,.02),0,"texture cannot restore removed background");
  }
  await page.screenshot({path:path.join(folder,"textures-"+width+".png")});
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(opaquePixels).toBe(textureBase);
  await dialog.getByRole("button",{name:"Повторить действие"}).tap();
  await expect.poll(opaquePixels).toBeLessThan(textureBase);
  await presets.getByRole("button",{name:"Без текстуры",exact:true}).tap();
  await expect.poll(opaquePixels).toBe(textureBase);

  await expect(dialog.getByRole("button",{name:"Применить",exact:true})).toHaveCount(0);
  await expect(dialog.getByRole("button",{name:"Восстановить исходник"})).toHaveCount(0);
  await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();
  await expect(dialog).toHaveCount(0);
  // Reopen and verify all completed edits are preserved on exit.
  await settings.tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
  await backgroundTool.tap();
  await expect(dialog.locator("[data-auto-confirm]")).toBeVisible();
  await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();
  await settings.tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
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
  await settings.tap();
  await expect(dialog.locator("[data-print-quality=good]")).toBeVisible();
  await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();

  await expect(cross).toBeVisible();
  await cross.tap();
  await expect(settings).toHaveCount(0);
  await expect(cross).toBeHidden();
  if(width===390){
    // Partially transparent artwork must still invoke the model, not early-return.
    await editor.getByRole("button",{name:"Каталог",exact:true}).tap();
    const complex=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="g"><stop stop-color="#29475b"/><stop offset="1" stop-color="#e1c4a4"/></linearGradient></defs><rect x="30" y="20" width="580" height="440" fill="url(#g)"/><ellipse cx="320" cy="240" rx="128" ry="165" fill="#bb2938"/></svg>')).png().toBuffer();
    await input.setInputFiles({name:"complex-editor.png",mimeType:"image/png",buffer:complex});
    await editor.getByRole("button",{name:"Расположение",exact:true}).tap();
    await layerPicker.tap();
    await page.getByRole("button",{name:/complex-editor/}).last().tap();
    await settings.tap();
    await backgroundTool.tap();
    await expect(dialog.locator("[data-auto-confirm]")).toBeVisible();
    const maskResponse=page.waitForResponse(r=>r.url().includes("/api/k52/print-mask")&&r.request().method()==="POST");
    await dialog.locator("[data-auto-confirm]").tap();
    assert.equal((await maskResponse).status(),200,"actual UI invokes model on partial-alpha input");
    await expect(dialog.getByText("Фон удалён.",{exact:true})).toBeVisible({timeout:20000});
    await dialog.getByRole("button",{name:"Вернуться к лекалам"}).tap();
    await expect(dialog).toHaveCount(0);
    await cross.tap();
    await expect(cross).toBeHidden();
  }
  const nav=editor.locator("nav");
  const footer=(await nav.boundingBox()).y;
  const from=await divider.boundingBox();
  await dragDivider(Math.min(footer-75,from.y+165));
  await expect(dock).toBeVisible();
  await dragDivider(footer-10);
  await expect(dock).toBeHidden();
  await editor.getByRole("button",{name:"Дизайн",exact:true}).tap();
  await expect(dock).toBeVisible();
  if(width===390){
    const ml=await page.evaluate(async()=>{
      const c=document.createElement("canvas");c.width=640;c.height=480;const g=c.getContext("2d");
      const grad=g.createLinearGradient(0,0,640,480);grad.addColorStop(0,"#29475b");grad.addColorStop(1,"#e1c4a4");
      g.fillStyle=grad;g.fillRect(0,0,640,480);
      for(let i=0;i<8;i++){g.fillStyle=i%2?"#718b75":"#415976";g.fillRect(i*80,355,80,125);}
      g.fillStyle="#b92d37";g.beginPath();g.ellipse(315,240,128,165,-.2,0,Math.PI*2);g.fill();
      g.fillStyle="#d0a244";g.beginPath();g.ellipse(315,109,42,37,.4,0,Math.PI*2);g.fill();
      const blob=await new Promise(r=>c.toBlob(r,"image/png"));
      const res=await fetch("/api/k52/print-mask",{method:"POST",headers:{"Content-Type":"image/png"},body:blob});
      const model=res.headers.get("x-k52-model");
      if(!res.ok)return {status:res.status,model};
      const response=await res.blob(),url=URL.createObjectURL(response),img=new Image();img.src=url;await img.decode();
      g.clearRect(0,0,640,480);g.drawImage(img,0,0);URL.revokeObjectURL(url);
      const center=g.getImageData(315,240,1,1).data[0],corner=g.getImageData(3,3,1,1).data[0];
      return {status:res.status,model,center,corner,width:img.naturalWidth,height:img.naturalHeight};
    });
    console.log("LOCAL ML",ml);
    assert.equal(ml.status,200);assert.equal(ml.model,"u2netp-qa");assert.equal(ml.width,640);assert.equal(ml.height,480);
    assert.ok(ml.center>ml.corner+35,"predicted foreground mask varies by subject");
  }
  console.log("PASS",width,height,"context tools, reversible hard color range, textures, pinch, undo/redo, cancelled edits, live 3D, shared dock, DPI");
  await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log("SCREENSHOTS",folder);
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
