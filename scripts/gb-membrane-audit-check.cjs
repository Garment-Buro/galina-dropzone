const {chromium,webkit,expect}=require('@playwright/test');
const assert=require('node:assert/strict');
const os=require('node:os'),path=require('node:path');
const engine=process.env.GB_WEBKIT==='1'?'webkit':'edge';
(async()=>{
 const browser=engine==='webkit'?await webkit.launch({headless:true}):await chromium.launch({channel:'msedge',headless:true});
 try {
  for(const [width,height] of [[390,711],[390,844],[320,640],[460,900]]){
   const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   const errors=[];page.on('pageerror',e=>errors.push(String(e)));
   await page.goto(process.env.GB_HOME_URL||'http://127.0.0.1:33673/gb-home',{waitUntil:'domcontentloaded'});
   await expect(page.locator('[data-edge=left]')).toHaveAttribute('data-source','campaign-snow.png',{timeout:30000});
   await page.locator('[class*="_catalogOpenTrigger__"]').tap({position:{x:50,y:80}});
   await expect(page.locator('[data-gb-home]')).toHaveAttribute('data-catalog-phase','open');
   const slug=process.env.GB_AUDIT_SLUG||'cropped-zip-hoodie';const card=page.locator('[data-feed-product="'+slug+'"]'),scroll=page.locator('[data-catalog-scroll]'),membrane=page.locator('[data-catalog-membrane]');
   const inspect=async(label)=>{
    await expect(membrane).toHaveAttribute('data-depth','14');
    await expect(membrane).toHaveAttribute('data-bending','false');
    const result=await membrane.evaluate(svg=>{
     const p=svg.querySelector('path[stroke-width]'),length=p.getTotalLength(),pts=[];
     for(let i=0;i<=2400;i++)pts.push(p.getPointAtLength(length*i/2400));
     const bad=[],edges=[];
     // A horizontal ray through the one closed contour must cross precisely
     // twice, even if a neighbouring shape is only partly on screen.
     for(let y=2;y<svg.clientHeight-2;y+=1){
      const xx=[];
      for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];if((a.y<=y&&b.y>y)||(a.y>y&&b.y<=y))xx.push(a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y));}
      if(xx.length!==2)bad.push([y,xx.length]);else edges.push({y,l:Math.min(...xx),r:Math.max(...xx)});
     }
     let maxTurn=0;for(let i=30;i<edges.length-30;i++){const a=edges[i-3],b=edges[i],c=edges[i+3];if(c.y-a.y!==6)continue;for(const side of ['l','r']){const turn=Math.abs(Math.atan2(c[side]-b[side],3)-Math.atan2(b[side]-a[side],3))*180/Math.PI;maxTurn=Math.max(maxTurn,turn)}}
     return {bad,maxTurn,finite:pts.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)),inside:pts.every(p=>p.x>=0&&p.x<=svg.clientWidth+1&&p.y>=0&&p.y<=svg.clientHeight+1)};
    });
    assert.equal(result.bad.length,0,label+' contour crosses itself '+JSON.stringify(result.bad.slice(0,5)));
    assert(result.finite&&result.inside,label+' contour in viewport');assert(result.maxTurn<65,label+' sharp side turn '+result.maxTurn.toFixed(1));
    assert.equal(await page.locator('[class*="_socialOutline__"]').count(),0,'no duplicate clipped outline');
   };
   await card.evaluate(e=>{const sc=e.closest('[data-catalog-scroll]');sc.scrollTop+=e.getBoundingClientRect().top-sc.getBoundingClientRect().top+4});
   await page.waitForTimeout(800);
   await inspect('closed');
   const box=await card.locator('[data-squircle-visual]').boundingBox();
   await page.touchscreen.tap(box.x+40,box.y+55);
   await expect(card.locator('[data-feed-social]')).toHaveAttribute('data-open','true');
   await page.waitForTimeout(600);await inspect('expanded');const overlap=await card.evaluate(e=>{const a=e.querySelector('[data-squircle-visual]').getBoundingClientRect(),b=e.querySelector('[class*="_socialSurface__"]').getBoundingClientRect();return a.bottom-b.top});assert(overlap>=34&&overlap<=38,'underlying full shape overlaps photo, no cut corner');
   await page.screenshot({path:path.join(os.tmpdir(),'gb-membrane-audit-'+engine+'-'+slug+'-'+width+'-'+height+'.png')});
   // Move the seam through the lower and upper clipping boundaries.
   for(const shift of [55,91,112,-238,-180]){
    await scroll.evaluate((e,shift)=>e.scrollTop+=shift,shift);
    await page.waitForTimeout(780);await inspect('offset '+shift);
   }
   await card.evaluate(e=>{const sc=e.closest('[data-catalog-scroll]');sc.scrollTop+=e.getBoundingClientRect().top-sc.getBoundingClientRect().top-10});
   await page.waitForTimeout(850);
   const v=await card.locator('[data-squircle-visual]').boundingBox();
   await page.touchscreen.tap(v.x+40,v.y+55);
   await page.waitForTimeout(650);await inspect('closed again');
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,width,height,'8 contour states');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
