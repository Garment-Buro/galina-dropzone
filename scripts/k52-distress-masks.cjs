
const sharp=require('sharp'),fs=require('fs');
const N=96, source='public/gb-constructor/k52-preview/textile.webp';
const clamp=x=>Math.min(1,Math.max(0,x));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};
const pct=(v,p)=>[...v].sort((a,b)=>a-b)[Math.floor(v.length*p)];
(async()=>{
 const options=[['fade',{left:330,top:15,width:290,height:290},.36],['abrasion',{left:337,top:15,width:280,height:280},.65],['rough',{left:7,top:333,width:290,height:230},.88]];
 const lines=[];
 for(const [id,region,strength] of options){
  const raw=await sharp(source).extract(region).resize(N,N,{fit:'fill'}).greyscale().raw().toBuffer();
  const blurred=await sharp(raw,{raw:{width:N,height:N,channels:1}}).blur(2.4).greyscale().raw().toBuffer();
  const broad=await sharp(raw,{raw:{width:N,height:N,channels:1}}).blur(8).greyscale().raw().toBuffer();
  const fine=Array.from(raw,(v,i)=>v-blurred[i]);
  const mid=Array.from(raw,(v,i)=>blurred[i]-broad[i]);
  const lo=pct(fine,.05),hi=pct(fine,.97),ml=pct(mid,.06),mh=pct(mid,.96),bl=pct(blurred,.05),bh=pct(blurred,.95);
  let tile=Buffer.alloc(N*N),thumb=Buffer.alloc(N*N*3);
  for(let i=0;i<tile.length;i++){
   const f=clamp((fine[i]-lo)/Math.max(2,hi-lo)),m=clamp((mid[i]-ml)/Math.max(2,mh-ml)),b=clamp((blurred[i]-bl)/Math.max(3,bh-bl));
   let a=id==='fade' ? (.14+.56*b)*(.74+.26*f) : id==='abrasion' ? (.11+.26*smooth(.16,.88,f)+.43*smooth(.12,.85,m))*(.65+.35*b) : (.11+.34*smooth(.12,.92,f)+.55*smooth(.1,.85,m))*(.60+.40*b);
   tile[i]=Math.round(255*clamp(a*strength*1.35));
   let v=Math.round(24+tile[i]*.80);
   thumb[i*3]=v;thumb[i*3+1]=v;thumb[i*3+2]=v;
  }
  lines.push('    '+id+': "'+tile.toString('base64')+'"');
  await sharp(thumb,{raw:{width:N,height:N,channels:3}}).resize(180,110,{fit:'fill'}).png().toFile('public/gb-constructor/k52-preview/wear-'+id+'.png');
 }
 fs.writeFileSync('lib/gb-constructor/pattern-renderer/distress-mask-data.ts','// Derived from the existing project textile.webp swatch. Numerical alpha masks, not physical measurements.\nexport const wearMaskSize = '+N+';\nexport const wearMaskData = {\n'+lines.join(',\n')+'\n} as const;\n');
})().catch(e=>{console.error(e);process.exit(1)});
