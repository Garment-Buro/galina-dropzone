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
  await page.goto(process.env.K52_EDITOR_URL || "http://127.0.0.1:33639/constructor?mode=partner&productId=6&preview=k52",{waitUntil:"domcontentloaded",timeout:60000});
  const editor=page.locator("#constructor-patterns");
  await expect(editor).toBeVisible({timeout:60000});
  await expect(editor.getByRole("button",{name:"Расположение",exact:true})).toBeVisible({timeout:60000});
  const input=editor.locator('input[type=file][multiple]');
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect width="2400" height="1600" fill="#ffffff"/><rect x="400" y="350" width="1600" height="900" rx="60" fill="#d23e35"/><circle cx="1200" cy="800" r="220" fill="white"/></svg>');
  const buffer=await sharp(svg).png().toBuffer();
  await input.setInputFiles({name:"sample-editor.png",mimeType:"image/png",buffer});
  await expect(editor.getByRole("button",{name:/sample-editor/})).toBeVisible({timeout:30000});
  await editor.getByRole("button",{name:"Расположение",exact:true}).tap();
  const layerPicker=editor.getByRole("button",{name:/Слои и инструменты/});
  await layerPicker.tap();
  await page.getByRole("button",{name:/sample-editor/}).last().tap();
  const settings=editor.locator("button").filter({has:page.locator("i[data-level]")});
  await expect(settings).toBeVisible();
  await expect(settings.locator("i")).toHaveAttribute("data-level","good");
  await settings.tap();
  await expect(page.getByText("Разрешение достаточное",{exact:true})).toBeVisible();
  const size=page.locator('input[inputmode=decimal]').first();
  await size.fill("60");await size.press("Enter");
  await expect(page.locator("[data-print-quality=bad]")).toBeVisible();
  await page.getByRole("button",{name:"Уменьшить до чёткого размера"}).tap();
  await expect(page.locator("[data-print-quality=good]")).toBeVisible();

  await page.getByRole("button",{name:"Редактировать изображение"}).tap();
  const dialog=page.getByRole("dialog",{name:"Редактирование принта"});
  await expect(dialog).toBeVisible();
  const canvas=dialog.locator("canvas");
  const alpha=(x,y)=>canvas.evaluate((c,p)=>c.getContext("2d").getImageData(Math.round(c.width*p[0]),Math.round(c.height*p[1]),1,1).data[3],[x,y]);
  assert.equal(await alpha(.02,.02),255);
  await dialog.getByRole("button",{name:"Автофон"}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
  assert.equal(await alpha(.5,.5),255,"interior white must stay");
  await dialog.getByRole("button",{name:"До",exact:true}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(255);
  await dialog.getByRole("button",{name:"После",exact:true}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
  await page.screenshot({path:path.join(folder,"editor-"+width+".png")});
  await dialog.getByRole("button",{name:"Ластик",exact:true}).tap();
  const b=await canvas.boundingBox();
  await page.touchscreen.tap(b.x+b.width*.5,b.y+b.height*.5);
  await expect.poll(()=>alpha(.5,.5)).toBeLessThan(255);
  await dialog.getByRole("button",{name:"Отменить действие"}).tap();
  await expect.poll(()=>alpha(.5,.5)).toBe(255);
  await dialog.getByRole("button",{name:"Дополнительные настройки"}).tap();
  await expect(dialog.getByRole("button",{name:"Удалить область по цвету"})).toBeVisible();
  await dialog.getByRole("button",{name:"Применить"}).tap();
  await expect(dialog).toHaveCount(0);
  // Reopen and verify the applied mask and original were preserved.
  await settings.tap();await page.getByRole("button",{name:"Редактировать изображение"}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(0);
  await dialog.getByRole("button",{name:"До",exact:true}).tap();
  await expect.poll(()=>alpha(.02,.02)).toBe(255);
  await dialog.getByRole("button",{name:"Закрыть редактор"}).tap();
  await expect(dialog).toHaveCount(0);
  await page.screenshot({path:path.join(folder,"workspace-"+width+".png")});
  console.log("PASS",width,height,"source DPI, isolated background, protected interior, comparison, eraser, undo, mask retained, original retained");
  await page.close();
 }
 assert.deepEqual(errors,[]);
 console.log("SCREENSHOTS",folder);
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
