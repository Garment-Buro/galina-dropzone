const {chromium,expect}=require('@playwright/test');const assert=require('node:assert/strict');
const base=process.env.GB_TEST_BASE||'http://127.0.0.1:33678';
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{
 for(const [width,height] of [[390,844],[320,640]]){
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  await page.goto(base+'/constructor?mode=partner&productId=6&preview=k52&chooseBlank=1',{waitUntil:'domcontentloaded',timeout:60000});
  const empty=page.locator('[data-empty-base]');await expect(empty).toBeVisible({timeout:30000});
  await empty.getByRole('button').tap();await expect(page.locator('[data-base-gallery]')).toBeVisible();
  await page.locator('[data-base-select]').tap();await page.locator('[data-base-choice]').tap();
  const tabs=page.locator('[data-design-view]'),button=name=>page.getByRole('button',{name,exact:true});
  await expect(tabs).toHaveAttribute('data-design-view','catalog');await expect(button('Заклёпки')).toBeEnabled({timeout:30000});
  await button('Заклёпки').tap();await expect(tabs).toHaveAttribute('data-design-view','catalog');await expect(page.locator('[data-rivets]')).toHaveCount(0);
  await expect(button('Расставить')).toBeVisible();await page.getByRole('slider',{name:'Диаметр'}).fill('12');
  await button('Расставить').tap();await expect(page.locator('[data-rivets]')).toBeVisible({timeout:30000});
  await page.locator('[data-rivets]').getByRole('button',{name:'Каталог'}).tap();await expect(tabs).toHaveAttribute('data-design-view','catalog');await expect(button('Расставить')).toBeVisible();
  await button('Принты').tap();await expect(tabs).toHaveAttribute('data-design-view','catalog');await button('Заклёпки').tap();await expect(tabs).toHaveAttribute('data-design-view','catalog');await expect(button('Расставить')).toBeVisible();
  console.log('PASS rivets catalogue and explicit placement',width);await page.close();
 }
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 await page.goto(base+'/gb-home',{waitUntil:'domcontentloaded',timeout:60000});await expect(page.locator('[data-edge=left]')).toHaveAttribute('data-source','campaign-snow.png',{timeout:30000});
 await page.locator('[class*="_catalogOpenTrigger__"]').tap({position:{x:50,y:80}});await expect(page.locator('[data-gb-home]')).toHaveAttribute('data-catalog-phase','open');
 const sc=page.locator('[data-catalog-scroll]'),box=await sc.boundingBox();
 await sc.evaluate(e=>{window.__scrollCalls=0;const actual=e.scrollTo.bind(e);e.scrollTo=(...args)=>{window.__scrollCalls++;return actual(...args)};window.__trace=[];window.__start=performance.now();const tick=t=>{window.__trace.push({t:t-window.__start,y:e.scrollTop,flow:e.dataset.flow});if(t-window.__start<2500)requestAnimationFrame(tick)};requestAnimationFrame(tick);});
 const cdp=await page.context().newCDPSession(page),x=box.x+60,y=box.y+box.height*.65;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*12}]});await page.waitForTimeout(8);}
 const released=await sc.evaluate(e=>({t:performance.now()-window.__start,y:e.scrollTop}));
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(2200);
 const result=await page.evaluate(()=>({calls:window.__scrollCalls,trace:window.__trace}));
 const tail=result.trace.filter(v=>v.t>=released.t);const final=tail.at(-1),travel=final.y-released.y;
 console.log('MOMENTUM',travel,'native frames',tail.length,'forced calls',result.calls);
 assert.equal(result.calls,0,'no scripted scrollTo can cut off native momentum');
 assert(travel>10,'native momentum continues after release');
 assert(tail.every((v,i)=>!i||v.y>=tail[i-1].y-1),'no rebound in normal scrolling');
 const first=tail.filter(v=>v.t-released.t<180),last=tail.filter(v=>v.t-released.t>1000);
 assert(first.length>1&&last.length>1&&first.at(-1).y-first[0].y>last.at(-1).y-last[0].y,'native motion decelerates at end');
 console.log('PASS free native catalogue deceleration');await page.close();
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
