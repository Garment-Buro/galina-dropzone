const {chromium,expect}=require('@playwright/test');const assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path');
const pieces=require('../public/gb-constructor/k52-preview/panels.json');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
 for(const [width,height] of [[390,844],[320,640]]){
  const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  await p.goto((process.env.GB_TEST_BASE||'http://127.0.0.1:33678')+'/constructor?mode=partner&productId=6&preview=k52&chooseBlank=1',{waitUntil:'domcontentloaded',timeout:60000});
  const empty=p.locator('[data-empty-base]');await expect(empty).toBeVisible({timeout:30000});await empty.getByRole('button').tap();await expect(p.locator('[data-base-gallery]')).toBeVisible();await p.locator('[data-base-select]').tap();await p.locator('[data-base-choice]').tap();
  const tabs=p.locator('[data-design-view]');await expect(tabs).toHaveAttribute('data-design-view','catalog');await p.waitForTimeout(500);await p.screenshot({path:path.join(os.tmpdir(),'k52-focus-catalog-'+width+'.png')});const print=p.locator('[data-catalog-press][aria-pressed]:visible').first();
  await expect(print).toBeEnabled({timeout:30000});await print.tap();await expect(print).toHaveAttribute('aria-pressed','true',{timeout:30000});
  await tabs.getByRole('button',{name:'Расположение'}).tap();const board=p.locator('canvas[data-k52-board-mode]');await expect(board).toHaveAttribute('data-k52-board-mode','all',{timeout:30000});
  await p.waitForTimeout(500);let b=await board.boundingBox(),s=Number(await board.getAttribute('data-k52-board-scale'));
  const slots=JSON.parse(await board.getAttribute('data-k52-board-geometry')),art=JSON.parse(await board.getAttribute('data-k52-board-artwork'))[0],back=slots.find(v=>v.part===0);
  const a={x:b.x+art.x,y:b.y+art.y},z={x:b.x+back.x+back.w*.5,y:b.y+back.y+back.h*.45};
  console.log('drag',width,b,art,back,a,z);await p.screenshot({path:path.join(os.tmpdir(),'k52-focus-before-drag-'+width+'.png')});
  const cdp=await p.context().newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});for(let i=1;i<=16;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:a.x+(z.x-a.x)*i/16,y:a.y+(z.y-a.y)*i/16}]});await p.waitForTimeout(15);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(board).toHaveAttribute('data-k52-board-part','0',{timeout:15000});
  const model=p.locator('canvas[data-k52-zoom]');await expect(model).toBeVisible({timeout:30000});await p.waitForTimeout(450);
  await p.screenshot({path:path.join(os.tmpdir(),'k52-focus-before-'+width+'.png')});
  await p.getByRole('button',{name:'Слои и инструменты'}).tap();await expect(board).toHaveAttribute('data-k52-board-mode','piece');await expect(board).toHaveAttribute('data-k52-board-part','0');await expect(board).toHaveAttribute('data-k52-board-slots','1');await expect(model).toHaveAttribute('data-k52-region','0');
  await p.waitForTimeout(700);const newScale=Number(await board.getAttribute('data-k52-board-scale')),zoom=Number(await model.getAttribute('data-k52-zoom'));const popup=await p.locator('[data-industrial]').filter({hasText:'Инструменты'}).boundingBox(),preview=await model.boundingBox();assert(popup.y>=preview.y+preview.height-4,'layers menu must not cover 3D view');assert(newScale>s*1.35,'back pattern grows');assert(zoom>1.1,'3D back comes closer');console.log('PASS focus back',width,'board',s,newScale,'zoom',zoom);
  await p.screenshot({path:path.join(os.tmpdir(),'k52-focus-after-'+width+'.png')});await p.close();
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
