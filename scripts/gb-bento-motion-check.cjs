const {chromium,webkit,expect}=require('@playwright/test');const assert=require('node:assert/strict');const fs=require('node:fs'),ts=require('typescript');
const lib={};new Function('exports',ts.transpileModule(fs.readFileSync('lib/gb-swipe-motion.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(lib);
for(const [from,target,v] of [[.23,1,3],[.77,0,-3],[0,1,0],[1,0,0],[.4,1,20],[.6,0,-20]]){
 let prior=from,tail=[];for(let i=0;i<80;i++){const m=lib.bentoSpring(from,target,v,i/120);assert(m.position>=0&&m.position<=1);assert((m.position-prior)*Math.sign(target-from)>=-1e-8,'no overshoot or reverse');prior=m.position;if(i>50&&!m.done)tail.push(Math.abs(m.velocity));}assert.equal(prior,target);assert(tail.every((n,i)=>i===0||n<=tail[i-1]+1e-7),'settles with deceleration');
}
assert.equal(lib.bentoTarget(.28,0),0);assert.equal(lib.bentoTarget(.28,2.1),1);assert.equal(lib.bentoTarget(.72,-2.1),0);
for(let i=0;i<=100;i++){const s=lib.bentoStages(i/100);assert(s.slide===0||s.squeeze>=1-1e-7,'compression first');assert(s.squeeze<=1&&s.slide<=1);}
(async()=>{for(const kind of ['edge','webkit']){
 const b=kind==='edge'?await chromium.launch({channel:'msedge',headless:true}):await webkit.launch({headless:true});
 try{const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 await p.goto(process.env.GB_HOME_URL||'http://127.0.0.1:33673/gb-home',{waitUntil:'domcontentloaded'});
 await expect(p.locator('[data-edge=left]')).toHaveAttribute('data-source','campaign-snow.png',{timeout:30000});
 const stage=p.locator('[data-bento-scroll]'),grid=p.locator('[data-bento-active]'),box=await stage.boundingBox(),read=()=>stage.evaluate(e=>Number(e.style.getPropertyValue('--bento-progress')||0));
 const x=box.x+box.width-22,y=box.y+55;
 const drag=async(duration)=>{await p.mouse.move(x,y);await p.mouse.down();for(let i=1;i<=5;i++){await p.mouse.move(x-70*i/5,y);if(duration>0)await p.waitForTimeout(duration/5);}await p.mouse.up();};
 await drag(430);await p.waitForTimeout(730);assert(Math.abs(await read())<.005,'slow short drag returns');
 await drag(0);await p.waitForTimeout(720);assert(Math.abs(await read()-1)<.005,'fast short drag commits');
 await expect(grid).toHaveAttribute('data-bento-active','1');
 const samples=await stage.evaluate(async e=>{const values=[];const buttons=e.parentElement.querySelectorAll('button');const dot=e.parentElement.querySelector('[class*="_bentoPagination__"] button');dot.click();const start=performance.now();await new Promise(r=>{const f=t=>{values.push({t:t-start,p:Number(e.style.getPropertyValue('--bento-progress')||0),s:Number(e.style.getPropertyValue('--squeeze')||0),a:Number(e.style.getPropertyValue('--calendar-slide')||0)});if(t-start<720)requestAnimationFrame(f);else r()};requestAnimationFrame(f)});return values;});
 assert(samples.length>10);assert(samples.every((v,i)=>!i||v.p<=samples[i-1].p+1e-6),'no reverse during closing');
 assert(samples.every(v=>v.a===0||v.s>=.9999),'two stages');assert(samples.at(-1).p<.005);const speeds=samples.slice(1).map((v,i)=>Math.abs(v.p-samples[i].p)/Math.max(1,v.t-samples[i].t));assert(Math.max(...speeds.slice(-5))<Math.max(...speeds.slice(0,-5))*.15,'settles with a slow tail');
 console.log('PASS',kind,'slow/fast flick, continuous two-stage settle',samples.length,'frames');
 }finally{await b.close()}
}})().catch(e=>{console.error(e);process.exit(1)});
