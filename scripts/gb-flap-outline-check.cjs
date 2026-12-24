const {chromium,expect}=require('@playwright/test');const assert=require('node:assert/strict');const os=require('node:os'),path=require('node:path');
(async()=>{const browser=await chromium.launch({channel:'msedge',headless:true});try{for(const [width,height] of [[390,844],[460,900]]){
 const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(process.env.GB_HOME_URL||'http://127.0.0.1:33673/gb-home',{waitUntil:'domcontentloaded',timeout:60000});
 const home=page.locator('[data-gb-home]'),hero=page.locator('[data-gb-catalog]'),scroll=page.locator('[data-catalog-scroll]'),membrane=page.locator('[data-catalog-membrane]'),card=page.locator('[data-feed-product="atelier-collaba"]');
 await expect(home.locator('[data-edge=left]')).toHaveAttribute('data-source','campaign-snow.png',{timeout:30000});await hero.locator('[class*="_catalogOpenTrigger__"]').tap({position:{x:50,y:80}});await expect(home).toHaveAttribute('data-catalog-phase','open');await page.waitForTimeout(600);
 await card.evaluate(e=>{const sc=e.closest('[data-catalog-scroll]');sc.scrollTop+=e.getBoundingClientRect().top-sc.getBoundingClientRect().top-50});await page.waitForTimeout(700);
 const v=await card.locator('[class*="_feedVisual__"]').boundingBox();await page.touchscreen.tap(v.x+40,v.y+50);await expect(card.locator('[data-feed-social]')).toHaveAttribute('data-open','true');await page.waitForTimeout(1200);
 await expect(membrane).toHaveAttribute('data-depth','14');await expect(membrane).toHaveAttribute('data-flap-joints','1');await expect(membrane).toHaveAttribute('data-bending','false');
 const metrics=await card.evaluate(e=>{
 const outline=e.querySelector('[class*="_socialOutline__"] path'),outer=document.querySelector('[data-catalog-membrane] path[stroke-width]');const block=e.querySelector('[class*="_socialSurface__"]').getBoundingClientRect();
 function points(p){const length=p.getTotalLength(),m=p.getScreenCTM(),out=[];for(let i=0;i<=2000;i++){const q=p.getPointAtLength(length*i/2000);out.push(new DOMPoint(q.x,q.y).matrixTransform(m))}return out}
 function at(poly,y){const found=[];for(let i=0;i+1<poly.length;i++){const a=poly[i],b=poly[i+1];if((a.y<=y&&b.y>=y)||(a.y>=y&&b.y<=y)){if(Math.abs(a.y-b.y)<.001)continue;const t=(y-a.y)/(b.y-a.y);found.push(a.x+(b.x-a.x)*t)}}return [Math.min(...found),Math.max(...found)]}
 const outerP=points(outer),innerP=points(outline);
 return {shadow:getComputedStyle(e).boxShadow,edges:[.12,.33,.62,.86,.96].map(t=>{const y=block.top+block.height*t,o=at(outerP,y),i=at(innerP,y);return {t,left:Math.round((i[0]-o[0])*10)/10,right:Math.round((o[1]-i[1])*10)/10}})}
 });console.log('FLAP',width,metrics);assert.equal(metrics.shadow,'none');assert(metrics.edges.every(m=>Math.abs(m.left)<3&&Math.abs(m.right)<3),'membrane hugs actual bevel within 3px');
 await page.screenshot({path:path.join(os.tmpdir(),'gb-flap-snug-'+width+'.png')});assert.deepEqual(errors,[]);await page.close();console.log('PASS',width);
}}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
