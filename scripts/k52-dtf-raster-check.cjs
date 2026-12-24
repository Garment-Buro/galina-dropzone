const assert=require("node:assert/strict");const sharp=require("sharp");
const {alphaClusteredDots,makeDtfQaRaster}=require("../lib/server/dtf-qa-raster.ts");
(async()=>{
 const p={id:"dtf-qa-300dpi-25lpi-unapproved",dpi:300,lpi:25,release:false};
 const w=120,h=120,input=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let i=(y*w+x)*4;input[i]=132;input[i+1]=35;input[i+2]=208;input[i+3]=x<24?0:x>=96?255:128;}
 const {output,report}=alphaClusteredDots(input,w,h,p);
 let partialSolid=0;
 for(let i=0;i<input.length;i+=4){assert.equal(output[i],input[i]);assert.equal(output[i+1],input[i+1]);assert.equal(output[i+2],input[i+2]);assert.ok(output[i+3]===0||output[i+3]===255);if(input[i+3]===0||input[i+3]===255)assert.equal(output[i+3],input[i+3]);if(input[i+3]===128&&output[i+3]===255)partialSolid++;}
 assert.ok(Math.abs(partialSolid/report.partialPixels-.5)<.02);
 assert.deepEqual(alphaClusteredDots(input,w,h,p).output,output);
 const original=await sharp(input,{raw:{width:w,height:h,channels:4}}).png().toBuffer();
 const {png,meta}=await makeDtfQaRaster(original,25.4,25.4,p);
 assert.equal(meta.widthPixels,300);assert.equal(meta.heightPixels,300);assert.equal(meta.release,false);
 const decoded=await sharp(png).ensureAlpha().raw().toBuffer(); for(let i=3;i<decoded.length;i+=4)assert.ok(decoded[i]===0||decoded[i]===255);
 console.log("PASS: RGB unchanged during alpha screening; opaque and transparent pixels preserved; half alpha ~50%; final 300x300, binary alpha, deterministic, QA-only.");
})().catch(err=>{console.error(err);process.exitCode=1;});
