/** Gesture physics following Apple's continuous position/velocity guidance
 *  (WWDC18 Designing Fluid Interfaces, WWDC23 Animate with springs).
 *  Normalized swipe progress is dimensionless, velocity is progress/second.
 *  This is a critically damped web approximation, not an Apple API. */
export const clamp01=(v:number)=>Math.max(0,Math.min(1,v));
export const bentoStages=(progress:number)=>{
  const p=clamp01(progress);
  const a=clamp01(p*2),b=clamp01((p-.5)*2);
  // Tangents agree at the handoff: finish squeezing before horizontal arrival.
  return {squeeze:a+a*a-a*a*a,slide:b*b*(2-b)};
};
export function bentoTarget(progress:number,velocity:number){
  // Project a short inertial tail. A fast flick commits even from a short drag;
  // a tentative drag rests back on its original page.
  return clamp01(progress+Math.max(-5,Math.min(5,velocity))*.18)>=.5?1:0;
}
export function bentoSpring(from:number,target:number,initialVelocity:number,seconds:number){
  const omega=15,delta=from-target;
  // Critical damping and bounded toward-target velocity produce a smooth
  // approach with no rubber-band rebound or travelling beyond either page.
  const distance=Math.abs(delta),direction=Math.sign(target-from);
  const v=direction*Math.max(0,Math.min(omega*distance,initialVelocity*direction));
  const k=v+omega*delta,t=Math.max(0,seconds),e=Math.exp(-omega*t);
  const position=target+(delta+k*t)*e;
  const velocity=(v-omega*k*t)*e;
  const done=(Math.abs(position-target)<.0017&&Math.abs(velocity)<.035)||t>.68;
  return {position:done?target:clamp01(position),velocity:done?0:velocity,done};
}
export function bentoGestureVelocity(samples:{p:number;t:number}[],time:number){
  const recent=samples.filter(s=>time-s.t<=100);
  if(recent.length<2||time-recent[recent.length-1].t>70)return 0;
  const a=recent[0],b=recent[recent.length-1],dt=(b.t-a.t)/1000;
  return dt>.007?Math.max(-5,Math.min(5,(b.p-a.p)/dt)):0;
}
