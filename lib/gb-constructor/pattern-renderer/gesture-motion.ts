// Gesture velocity in CSS pixels per millisecond. Frame-rate independent
// exponential decay, with no spring or bounce beyond a hard bound.
export type MotionSample={x:number;y:number;at:number;vx:number;vy:number};
export function motionSample(x:number,y:number,at=performance.now()):MotionSample{return {x,y,at,vx:0,vy:0};}
export function updateMotion(sample:MotionSample,x:number,y:number,at=performance.now()){
    const raw=at-sample.at;
    if(raw<=0)return;
    const dt=Math.max(5,Math.min(100,raw)),weight=1-Math.exp(-dt/35);
    const vx=(x-sample.x)/dt,vy=(y-sample.y)/dt;
    sample.vx=(raw>100?0:sample.vx)*(1-weight)+vx*weight;
    sample.vy=(raw>100?0:sample.vy)*(1-weight)+vy*weight;
    sample.x=x;sample.y=y;sample.at=at;
}
export function releaseVelocity(sample:MotionSample,axis:"x"|"y",now=performance.now()){
    const age=now-sample.at;
    if(age>120||matchMedia("(prefers-reduced-motion: reduce)").matches)return 0;
    const value=(axis==="x"?sample.vx:sample.vy)*Math.exp(-Math.max(0,age)/80);
    return Math.max(-4,Math.min(4,value));
}
export function decayStep(velocity:number,elapsed:number,constant=235){
    const factor=Math.exp(-Math.max(0,elapsed)/constant);
    return {delta:velocity*constant*(1-factor),velocity:velocity*factor};
}
export function coast(velocity:number,move:(delta:number)=>boolean,finish:()=>void,constant=235){
    let frame=0,last=performance.now(),done=false,elapsed=0;
    const stop=()=>{if(done)return;done=true;cancelAnimationFrame(frame);finish();};
    function step(now:number){
        if(done||document.hidden){stop();return;}
        const dt=Math.min(160,Math.max(1,now-last));last=now;elapsed+=dt;
        const result=decayStep(velocity,dt,constant);velocity=result.velocity;
        if(!move(result.delta)||Math.abs(velocity)<.035||elapsed>1100){stop();return;}
        frame=requestAnimationFrame(step);
    }
    if(Math.abs(velocity)<.10){stop();return ()=>{};}
    frame=requestAnimationFrame(step);return stop;
}

// Let the browser animate an actual overflow scroller rather than issuing
// dozens of main-thread scrollTop/scrollLeft mutations after release.
export function nativeGlide(el:HTMLElement,axis:"x"|"y",velocity:number,finish:()=>void,constant=250):(()=>void)|null{
    const horizontal=axis==="x",position=()=>horizontal?el.scrollLeft:el.scrollTop;
    const max=horizontal?el.scrollWidth-el.clientWidth:el.scrollHeight-el.clientHeight;
    const from=position(),to=Math.max(0,Math.min(max,from-velocity*constant));
    if(Math.abs(to-from)<4)return null;
    let done=false,timer=0,limit=0;
    const complete=()=>{
        if(done)return;done=true;
        window.clearTimeout(timer);window.clearTimeout(limit);
        el.removeEventListener("scroll",onScroll);el.removeEventListener("scrollend",complete);
        finish();
    };
    const onScroll=()=>{window.clearTimeout(timer);timer=window.setTimeout(complete,110);};
    el.addEventListener("scroll",onScroll,{passive:true});el.addEventListener("scrollend",complete);
    limit=window.setTimeout(complete,1300);
    el.scrollTo(horizontal?{left:to,behavior:"smooth"}:{top:to,behavior:"smooth"});
    return ()=>{
        if(done)return;
        // Freeze at the current, actually displayed scroll position on a new touch.
        const current=position();el.scrollTo(horizontal?{left:current,behavior:"instant"}:{top:current,behavior:"instant"});
        complete();
    };
}
