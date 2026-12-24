const {chromium,expect}=require('@playwright/test');const assert=require('node:assert/strict');const os=require('node:os'),path=require('node:path');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{for(const width of [390,460]){
 const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 await page.goto(process.env.GB_HOME_URL||'http://127.0.0.1:33673/gb-home',{waitUntil:'domcontentloaded',timeout:60000});
 const home=page.locator('[data-gb-home]'),hero=page.locator('[data-gb-catalog]'),card=page.locator('[data-feed-product="atelier-collaba"]');
 await expect(home.locator('[data-edge=left]')).toHaveAttribute('data-source','campaign-snow.png',{timeout:30000});await hero.locator('[class*="_catalogOpenTrigger__"]').tap({position:{x:50,y:80}});await expect(home).toHaveAttribute('data-catalog-phase','open');
 await card.evaluate(e=>{const sc=e.closest('[data-catalog-scroll]');sc.scrollTop+=e.getBoundingClientRect().top-sc.getBoundingClientRect().top-50});await page.waitForTimeout(800);
 await card.evaluate(e=>{window.flapFrames=[];const sc=e.closest('[data-catalog-scroll]'),surface=e.querySelector('[class*="_socialSurface__"]'),bar=e.querySelector('[data-feed-social]'),svg=document.querySelector('[data-catalog-membrane]'),p=svg.querySelector('path[stroke-width]');const observe=new MutationObserver(()=>{const h=surface.getBoundingClientRect().height,visible=bar.getBoundingClientRect().height;window.flapFrames.push({h,visible,flow:sc.dataset.flow,depth:svg.dataset.depth,joint:svg.dataset.flapJoints});});observe.observe(p,{attributes:true,attributeFilter:['d']});setTimeout(()=>observe.disconnect(),1800)});
 const b=await card.locator('[class*="_feedVisual__"]').boundingBox();await page.touchscreen.tap(b.x+40,b.y+50);await page.waitForTimeout(750);
 const frames=await page.evaluate(()=>window.flapFrames);const middle=frames.filter(f=>f.visible>3&&f.visible<43);console.log('OPENING FLAP',width,frames.length,'middle',middle.map(f=>({h:Math.round(f.h),visible:Math.round(f.visible),flow:f.flow,depth:f.depth,joint:f.joint})));
 assert(middle.length>=3);assert(middle.every(f=>f.flow==='rest'&&f.depth==='14'&&f.joint==='1'&&Math.abs(f.h-f.visible-36)<2),'membrane hugs while panel grows, with no straight phase');
 await page.screenshot({path:path.join(os.tmpdir(),'gb-flap-liquid-'+width+'.png')});await page.close();console.log('PASS',width);
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
