/* Figma continuous corners: 38px radius, smoothing = 1.0.
   The 90 degree / full-smoothing case has two cubic arcs, no circular arc.
   Geometry follows the construction in https://www.figma.com/blog/desperately-seeking-squircles/
   and clamps to the available half-edge (as Figma does). */
export function gbCorner(width:number,height:number,radius=38) {
  const r=Math.max(0,Math.min(radius,width/4,height/4)),p=2*r;
  const c=r*(1-1/Math.sqrt(2)),b=(p-2*c)/3,a=2*b;
  return {r,p,c,b,a};
}
const n=(v:number)=>Math.round(v*1000)/1000;
export function gbSquirclePath(width:number,height:number,radius=38,ox=0,oy=0) {
  const {p,c,b,a}=gbCorner(width,height,radius);
  const corners=[{x:width-p,y:0,dx:1,dy:0},{x:width,y:height-p,dx:0,dy:1},{x:p,y:height,dx:-1,dy:0},{x:0,y:p,dx:0,dy:-1}];
  const point=(corner:typeof corners[number],u:number,v:number)=>n(ox+corner.x+corner.dx*u-corner.dy*v)+" "+n(oy+corner.y+corner.dy*u+corner.dx*v);
  let d="M "+n(ox+p)+" "+n(oy);
  for(const corner of corners){
    d+=" L "+point(corner,0,0)+" C "+point(corner,a,0)+" "+point(corner,a+b,0)+" "+point(corner,p-c,c);
    d+=" C "+point(corner,p,2*c)+" "+point(corner,p,b+2*c)+" "+point(corner,p,p);
  }
  return d+" Z";
}
function cubic(t:number,a:number,b:number,c:number,d:number){const u=1-t;return u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d;}
export function gbSquircleSideInset(width:number,height:number,atY:number,radius=38){
  const {p,c,b,a}=gbCorner(width,height,radius),y=Math.max(0,Math.min(atY,height-atY));
  if(y>=p||p===0)return 0;
  let lo=0,hi=1;
  const isFirst=y<=c;
  for(let i=0;i<18;i++){
    const t=(lo+hi)/2,cy=isFirst?cubic(t,0,0,0,c):cubic(t,c,2*c,b+2*c,p);
    if(cy<y)lo=t;else hi=t;
  }
  const t=(lo+hi)/2;
  return isFirst?cubic(t,p,p-a,p-a-b,c):cubic(t,c,0,0,0);
}
