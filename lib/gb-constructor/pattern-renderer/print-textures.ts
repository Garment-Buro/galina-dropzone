// Original, deterministic procedural masks: no external image or license needed.
// Only opacity changes; existing RGB, background mask and design stay intact.
export const printTextures=[
    {id:"none",label:"Без текстуры"},
    {id:"faded",label:"Выцветание"},
    {id:"worn",label:"Потёртости"},
    {id:"cracked",label:"Трещины"},
    {id:"grain",label:"Зерно"},
] as const;
export type PrintTexture=typeof printTextures[number]["id"];
function hash(x:number,y:number,seed=0){
    let h=Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(seed,1274126177);
    h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;
}
function noise(x:number,y:number,seed:number){
    const ix=Math.floor(x),iy=Math.floor(y),u=x-ix,v=y-iy,a=u*u*(3-2*u),b=v*v*(3-2*v);
    const top=hash(ix,iy,seed)*(1-a)+hash(ix+1,iy,seed)*a;
    const bottom=hash(ix,iy+1,seed)*(1-a)+hash(ix+1,iy+1,seed)*a;
    return top*(1-b)+bottom*b;
}
function crack(x:number,y:number){
    const ix=Math.floor(x),iy=Math.floor(y);let a=Infinity,b=Infinity;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
        const xx=ix+i,yy=iy+j;
        const dx=xx+.15+.7*hash(xx,yy,7)-x,dy=yy+.15+.7*hash(xx,yy,11)-y;
        const d=dx*dx+dy*dy;
        if(d<a){b=a;a=d;}else if(d<b)b=d;
    }
    return Math.sqrt(b)-Math.sqrt(a)<.045;
}
export function texturePixels(width:number,height:number,preset:PrintTexture,amount=100){
    const d=new Uint8ClampedArray(width*height*4);
    const scale=960/Math.max(width,height)/(Math.max(50,Math.min(200,amount))/100);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const px=x*scale,py=y*scale,i=(y*width+x)*4;
        const grain=hash(Math.floor(px/1.6),Math.floor(py/1.6),17);
        let cut=false;
        if(preset==="faded"){
            const patches=noise(px/35,py/35,5)*.65+noise(px/10,py/10,3)*.35;
            cut=grain<.025+.32*Math.max(0,patches-.30);
        }else if(preset==="worn"){
            const coarse=noise(px/21,py/8,9),fine=noise(px/5,py/2.5,13);
            cut=coarse*.7+fine*.3>.73 || (coarse>.52&&grain<.08);
        }else if(preset==="cracked"){
            const xx=px/45+noise(px/70,py/70,4)*.5,yy=py/45+noise(px/70,py/70,6)*.5;
            cut=crack(xx,yy)||grain<.004;
        }else if(preset==="grain")cut=grain<.12;
        d[i]=d[i+1]=d[i+2]=255;d[i+3]=cut?0:255;
    }
    return d;
}
export function textureCanvas(width:number,height:number,pixels:Uint8ClampedArray){
    const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext("2d")!,image=ctx.createImageData(width,height);
    image.data.set(pixels);ctx.putImageData(image,0,0);return canvas;
}
export function textureMask(width:number,height:number,preset:PrintTexture,amount=100){
    return textureCanvas(width,height,texturePixels(width,height,preset,amount));
}
