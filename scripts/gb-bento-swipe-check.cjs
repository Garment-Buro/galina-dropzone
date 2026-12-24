const {chromium,expect}=require('@playwright/test');const assert=require('node:assert/strict');const os=require('node:os'),path=require('node:path');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});try{for(const [width,height] of [[390,844],[320,640]]){
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(process.env.GB_HOME_URL||'http://127.0.0.1:33673/gb-home',{waitUntil:'domcontentloaded',timeout:60000});
 const home=page.locator('[data-gb-home]'),hero=page.locator('[data-gb-catalog]'),lower=page.locator('[data-bento-scroll]'),grid=page.locator('[data-bento-active]'),calendar=page.locator('[data-bento-page="1"]'),search=home.locator('label[class*="_search__"]'),logo=home.locator('[class*="_wordmark__"]'),dock=home.locator('[class*="_dockHandle__"]');
 await expect(home.locator('[data-edge=events]')).toHaveAttribute('data-source','campaign-snow.png',{timeout:30000});await expect(grid).toHaveAttribute('data-bento-active','0');
 const coords=async()=>Promise.all([hero,search,logo,dock].map(el=>el.boundingBox()));const before=await coords();
 await page.screenshot({path:path.join(os.tmpdir(),'gb-bento-first-'+width+'.png'),fullPage:true});
 const box=await lower.boundingBox(),cdp=await page.context().newCDPSession(page);const yy=Math.min(box.y+75,height-45),start=box.x+box.width-22;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y:yy}]});
 for(let i=1;i<=13;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start-i*(box.width-44)/13,y:yy}]});await page.waitForTimeout(15)}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await expect(grid).toHaveAttribute('data-bento-active','1');await page.waitForTimeout(650);
 const after=await coords();console.log('SWIPE',width,'lowerOffset',await lower.evaluate(e=>e.scrollLeft), 'upper',before.map((b,i)=>Math.abs(b.y-after[i].y)));
 assert(before.every((r,i)=>Math.abs(r.x-after[i].x)<2&&Math.abs(r.y-after[i].y)<2),'upper screen and dock stay stationary');
 assert(Math.abs(await lower.evaluate(e=>e.scrollLeft)-await calendar.evaluate(e=>e.offsetLeft))<3,'native snap aligns page');
 await expect(calendar.getByText('Пробежка в Москве')).toBeVisible();await expect(calendar.getByText('Carnival Night')).toBeHidden();await page.screenshot({path:path.join(os.tmpdir(),'gb-bento-events-collapsed-'+width+'.png'),fullPage:true});await calendar.getByRole('button',{name:'Развернуть события'}).tap();await expect(calendar).toHaveAttribute('data-events-expanded','true');await page.waitForTimeout(360);await expect(calendar.getByText('Carnival Night')).toBeVisible();await page.screenshot({path:path.join(os.tmpdir(),'gb-bento-events-'+width+'.png'),fullPage:true});
 await calendar.getByRole('button',{name:'12 ноября'}).tap();await expect(calendar.getByText('На этот день пока ничего нет')).toBeVisible();await calendar.getByRole('button',{name:'11 ноября'}).tap();await expect(calendar.getByText('Carnival Night')).toBeVisible();await calendar.getByRole('button',{name:'Свернуть события'}).tap();await expect(calendar.getByText('Carnival Night')).toBeHidden();
 await hero.locator('[class*="_catalogOpenTrigger__"]').tap({position:{x:50,y:80}});await expect(home).toHaveAttribute('data-catalog-open','true');await page.waitForTimeout(650);await home.getByRole('button',{name:'Закрыть каталог',exact:true}).tap();await expect(home).toHaveAttribute('data-catalog-open','false');await expect(grid).toHaveAttribute('data-bento-active','1');await page.waitForTimeout(580);
 await grid.getByRole('button',{name:'Сообщества и люди'}).tap();await expect(grid).toHaveAttribute('data-bento-active','0');await page.waitForTimeout(550);assert(await lower.evaluate(e=>e.scrollLeft)<3);await expect(home.locator('[data-gb-create]')).toBeVisible();assert.deepEqual(errors,[]);await page.close();console.log('PASS',width);
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
