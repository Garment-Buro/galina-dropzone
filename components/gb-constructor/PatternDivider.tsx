"use client";

import {useEffect,useRef,useState,type RefObject} from "react";
import {GripHorizontal} from "lucide-react";
import {clamp} from "@/lib/gb-constructor/pattern-renderer/layout";
import {coast,nativeGlide,motionSample,releaseVelocity,updateMotion,type MotionSample} from "@/lib/gb-constructor/pattern-renderer/gesture-motion";
import styles from "./PatternWorkspace.module.css";

type DockGesture={
    id:number; x:number; y:number; lastY:number; latestY:number; lastX:number;latestX:number;moved:boolean;axis:"x"|"y"|null;rail:HTMLElement|null;startLeft:number;press:HTMLButtonElement|null;
    height:number; available:number; min:number; max:number; footer:number;
    previous:string; priorSized:boolean; scroller:HTMLElement|null; startScroll:number;
    excess:number; resizing:boolean; raf:number;motion:MotionSample;surface:"rail"|"body"|"dock"|null;
};
const phoneLayout=()=>!matchMedia("(min-width:850px),(min-width:600px) and (orientation:landscape)").matches;
const noDockDrag="canvas,input,textarea,select,[contenteditable=true],[role=slider],[data-print-stage]";
function dimensions(workspace:HTMLElement,preview:HTMLElement){
    const css=getComputedStyle(workspace),available=workspace.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
    const footer=workspace.querySelector("nav")?.getBoundingClientRect().top??workspace.getBoundingClientRect().bottom;
    const nav=workspace.querySelector("nav") as HTMLElement|null;
    // Resolve the *same* CSS minimum used by the grid (including responsive clamp()).
    const gauge=document.createElement("div");
    gauge.style.cssText="position:absolute;visibility:hidden;pointer-events:none;width:0;height:var(--minimum);padding:0;border:0;";
    workspace.append(gauge);const minimum=gauge.getBoundingClientRect().height;gauge.remove();
    const min=workspace.dataset.sheet==="order"?Math.min(96,available*.24):Math.min(142,available*.30);
    return {available,footer,min,max:Math.max(min,available-(nav?.offsetHeight??0)-minimum),height:preview.clientHeight};
}
function scrollable(el:HTMLElement|null,root:HTMLElement){
    for(let n=el;n&&n!==root;n=n.parentElement){
        const overflow=getComputedStyle(n).overflowY;
        if(n.hasAttribute("data-dock-scroll")||(/auto|scroll/.test(overflow)&&n.scrollHeight>n.clientHeight+1))return n;
    }
    for(const n of Array.from(root.children)){
        if(n instanceof HTMLElement&&!n.hidden&&n.clientHeight>0&&(n.hasAttribute("data-dock-scroll")||(/auto|scroll/.test(getComputedStyle(n).overflowY)&&n.scrollHeight>n.clientHeight+1)))return n;
    }
    for(const n of root.querySelectorAll<HTMLElement>("[data-dock-scroll]"))if(n.clientHeight>0&&n.getClientRects().length)return n;
    return null;
}

export default function PatternDivider({preview,sheet,onCollapse}:{preview:RefObject<HTMLElement|null>;sheet?:string;onCollapse?:()=>void}){
    const property=sheet?"--pattern-preview-dock":"--pattern-preview";
    const handle=useRef<HTMLDivElement>(null),collapseRef=useRef(onCollapse);
    collapseRef.current=onCollapse;
    const legacy=useRef<{id:number;y:number;height:number;previous:string}|null>(null);
    const [value,setValue]=useState(44);
    const isDock=Boolean(sheet);
    useEffect(()=>{
        const node=preview.current,workspace=node?.parentElement;
        if(!node||!workspace)return;
        const update=()=>{if(!workspace.dataset.dividerDragging&&!workspace.dataset.dockAnimating&&workspace.clientHeight)setValue(Math.round(node.clientHeight/workspace.clientHeight*100));};
        const observer=new ResizeObserver(update);observer.observe(node);
        workspace.addEventListener("k52-dock-settled",update);
        return()=>{observer.disconnect();workspace.removeEventListener("k52-dock-settled",update);};
    },[preview]);

    useEffect(()=>{
        if(!isDock)return;
        const node=preview.current,workspace=node?.parentElement,root=handle.current?.closest<HTMLElement>("#k52-bottom-sheet");
        if(!node||!workspace||!root)return;
        let g:DockGesture|null=null,suppressClick=false,dispatchingTap=false;
        // A fully expanded print grid is an actual browser scroller. Avoid
        // capturing every finger move and running scrollTop/layout in JS.
        const updateNativePrint=()=>{
            const available=workspace.clientHeight;
            const enabled=phoneLayout()&&available>0&&node.clientHeight<=Math.min(142,available*.30)+3;
            if(enabled)workspace.dataset.nativePrintScroll="true";
            else delete workspace.dataset.nativePrintScroll;
        };
        const nativeObserver=new ResizeObserver(updateNativePrint);
        nativeObserver.observe(node);
        workspace.addEventListener("k52-dock-settled",updateNativePrint);
        updateNativePrint();
        const isNativePrint=(target:Element|null)=>Boolean(workspace.dataset.nativePrintScroll&&
            (target?.closest("[data-native-base-body]")||(target?.closest("[data-native-print-body]")&&!target.closest("[data-dock-horizontal]"))));
        // Only a downward gesture that begins at the top belongs to the sheet.
        // Scrolling inside the grid (including inertia) belongs to the browser.
        let topTouch:{id:number;x:number;y:number;latest:number;d:ReturnType<typeof dimensions>;dragged:boolean;raf:number}|null=null;
        const applyTopTouch=()=>{
            const t=topTouch;if(!t)return;t.raf=0;
            const next=clamp(t.d.height+t.latest-t.y,t.d.min,t.d.max);
            setHeight(next,t.d.available);
        };
        const touchMove=(event:TouchEvent)=>{
            const t=topTouch;if(!t)return;
            const f=Array.from(event.touches).find(x=>x.identifier===t.id);
            if(!f||event.touches.length!==1){endTopTouch();return;}
            if(!t.dragged){
                const dx=f.clientX-t.x,dy=f.clientY-t.y;
                if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
                if(dy<=0||Math.abs(dx)>Math.abs(dy)||!event.cancelable){endTopTouch();return;}
                t.dragged=true;suppressClick=true;workspace.dataset.dividerDragging="true";
            }
            if(event.cancelable)event.preventDefault();
            t.latest=f.clientY;
            if(!t.raf)t.raf=requestAnimationFrame(applyTopTouch);
        };
        const endTopTouch=()=>{
            const t=topTouch;if(!t)return;
            cancelAnimationFrame(t.raf);
            if(t.dragged){
                applyTopTouch();
                const height=clamp(t.d.height+t.latest-t.y,t.d.min,t.d.max);
                const hide=height>=t.d.max-1&&t.latest>=t.d.footer-36&&t.d.height+t.latest-t.y-t.d.max>=24;
                delete workspace.dataset.dividerDragging;
                if(hide)collapseRef.current?.();
                settle();
            }
            topTouch=null;
            root.removeEventListener("touchmove",touchMove);
        };
        const startTopTouch=(event:TouchEvent)=>{
            endTopTouch();
            const target=event.target instanceof Element?event.target:null;
            if(!isNativePrint(target)||event.touches.length!==1)return;
            const scroller=scrollable(target instanceof HTMLElement?target:target?.parentElement??null,root);
            if(!scroller||scroller.scrollTop>1)return;
            const f=event.touches[0];
            topTouch={id:f.identifier,x:f.clientX,y:f.clientY,latest:f.clientY,d:dimensions(workspace,node),dragged:false,raf:0};
            root.addEventListener("touchmove",touchMove,{passive:false});
        };
        let momentumStop:(()=>void)|null=null;
        const stopMomentum=()=>{
            const stop=momentumStop;momentumStop=null;
            if(stop){stop();return true;}return false;
        };
        const settle=()=>{delete workspace.dataset.dividerDragging;requestAnimationFrame(()=>workspace.dispatchEvent(new Event("k52-dock-settled")));};
        const setHeight=(height:number,available:number)=>{
            if(available<=0)return;
            workspace.dataset.dividerSized="true";
            workspace.style.setProperty("--pattern-preview-dock",`${clamp(height/available*100,0,100)}%`);
        };
        const down=(event:PointerEvent)=>{
            if(g||event.button!==0||!event.isPrimary||!phoneLayout()||workspace.dataset.inlinePrint||workspace.dataset.dockCollapsed)return;
            const interrupted=stopMomentum();
            suppressClick=interrupted;
            const target=event.target instanceof Element?event.target:null;
            if(!target||target.closest(noDockDrag))return;
            if(event.pointerType==="touch"&&isNativePrint(target))return;
            const scroller=scrollable(target instanceof HTMLElement?target:target.parentElement,root);
            const rail=target.closest<HTMLElement>("[data-dock-horizontal]");
            const press=interrupted?null:target.closest<HTMLButtonElement>("button[data-catalog-press],button[data-delete-uploaded],button[data-dock-press]");
            // Cancel residual snap/scroll animation before deciding tap vs drag.
            if(rail)rail.scrollTo({left:rail.scrollLeft,behavior:"auto"});
            const d=dimensions(workspace,node);
            g={id:event.pointerId,x:event.clientX,y:event.clientY,lastY:event.clientY,latestY:event.clientY,lastX:event.clientX,latestX:event.clientX,moved:false,axis:null,rail,startLeft:rail?.scrollLeft??0,press,...d,
                previous:workspace.style.getPropertyValue("--pattern-preview-dock"),priorSized:Boolean(workspace.dataset.dividerSized),
                scroller,startScroll:scroller?.scrollTop??0,excess:0,resizing:false,raf:0,motion:motionSample(event.clientX,event.clientY,event.timeStamp),surface:null};
        };
        const scrollRail=(s:DockGesture,dx:number)=>{
            if(!s.rail||!dx)return false;
            const before=s.rail.scrollLeft;s.rail.scrollLeft-=dx;
            s.surface="rail";return Math.abs(s.rail.scrollLeft-before)>.01;
        };
        const scrollBody=(s:DockGesture,dy:number)=>{
            if(!s.scroller||!dy)return false;
            const before=s.scroller.scrollTop;s.scroller.scrollTop-=dy;
            s.surface="body";return Math.abs(s.scroller.scrollTop-before)>.01;
        };
        const moveVertical=(s:DockGesture,dy:number,trackOverpull:boolean)=>{
            let changed=false;
            if(dy>0){
                // Finger down: consume existing content scroll first.
                if(s.scroller&&s.scroller.scrollTop>0){
                    const consume=Math.min(dy,s.scroller.scrollTop);
                    changed=scrollBody(s,consume)||changed;dy-=consume;
                }
                if(dy>0){
                    const next=clamp(s.height+dy,s.min,s.max),used=next-s.height;
                    if(trackOverpull)s.excess=Math.max(0,s.excess+dy-used);
                    if(Math.abs(used)>.01){
                        s.resizing=true;workspace.dataset.dividerDragging="true";s.height=next;setHeight(next,s.available);
                        s.surface="dock";changed=true;
                    }
                }
            }else if(dy<0){
                let amount=-dy;
                const undo=Math.min(amount,s.excess);s.excess-=undo;amount-=undo;
                const next=clamp(s.height-amount,s.min,s.max),used=s.height-next;
                if(used>.01){
                    s.resizing=true;workspace.dataset.dividerDragging="true";s.height=next;setHeight(next,s.available);
                    s.surface="dock";changed=true;
                }
                const remain=amount-used;
                if(remain>0)changed=scrollBody(s,-remain)||changed;
            }
            return changed;
        };
        const apply=()=>{
            const s=g;if(!s||!s.moved)return;
            s.raf=0;
            if(s.axis==="x"){
                const dx=s.latestX-s.lastX;s.lastX=s.latestX;scrollRail(s,dx);return;
            }
            const dy=s.latestY-s.lastY;s.lastY=s.latestY;moveVertical(s,dy,true);
        };
        const startMomentum=(s:DockGesture,releasedAt:number)=>{
            const axis=s.axis;if(!axis||!s.surface)return false;
            const velocity=releaseVelocity(s.motion,axis,releasedAt);
            // Slow repositioning stays exactly where the finger left it.
            if(Math.abs(velocity)<.12)return false;
            const surface=s.surface;
            if(surface==="body"&&s.resizing){settle();s.resizing=false;}
            if(axis==="x"&&s.rail)s.rail.dataset.horizontalDragging="true";
            s.excess=0;
            workspace.dataset.dockCoasting=surface;
            const finish=()=>{
                momentumStop=null;delete workspace.dataset.dockCoasting;if(s.rail)delete s.rail.dataset.horizontalDragging;
                if(s.resizing)settle();
            };
            const native=surface==="rail"?s.rail:surface==="body"?s.scroller:null;
            if(native){
                const stop=nativeGlide(native,surface==="rail"?"x":"y",velocity,finish,280);
                if(stop){momentumStop=stop;return true;}
                finish();return false;
            }
            momentumStop=coast(velocity,delta=>{
                if(!root?.isConnected||!workspace||workspace.dataset.dockAnimating||workspace.dataset.inlinePrint||workspace.dataset.dockCollapsed)return false;
                // Only an intentional panel drag can coast the panel. Content
                // momentum ending at its top never accidentally collapses it.
                return moveVertical(s,delta,false);
            },finish,180);
            return true;
        };
        const move=(event:PointerEvent)=>{
            const s=g;if(!s||s.id!==event.pointerId)return;
            updateMotion(s.motion,event.clientX,event.clientY,event.timeStamp);
            if(!s.moved){
                const dx=event.clientX-s.x,dy=event.clientY-s.y;
                if(Math.max(Math.abs(dx),Math.abs(dy))<6)return;
                // Lock direction once. A swipe (even at a rail edge) must
                // never become a card click when the finger is released.
                s.axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
                s.moved=true;suppressClick=true;
                if(s.axis==="x"&&s.rail)s.rail.dataset.horizontalDragging="true";
                // Interrupt any in-progress tab animation only for a vertical drag.
                if(s.axis==="y"&&workspace.dataset.dockAnimating){
                    const d=dimensions(workspace,node);Object.assign(s,d);
                    workspace.dataset.dividerDragging="true";s.resizing=true;
                    setHeight(s.height,s.available);
                    for(const animation of workspace.getAnimations())if((animation.effect as KeyframeEffect|null)?.target===workspace)animation.cancel();
                }
                try{root.setPointerCapture(event.pointerId);}catch{}
            }
            event.preventDefault();s.latestY=event.clientY;s.latestX=event.clientX;
            if(!s.raf)s.raf=requestAnimationFrame(apply);
        };
        const finish=(event:PointerEvent,cancel=false)=>{
            const s=g;if(!s||s.id!==event.pointerId)return;
            cancelAnimationFrame(s.raf);
            if(s.moved&&!cancel){s.latestY=event.clientY;s.latestX=event.clientX;apply();}
            g=null;
            if(cancel&&s.press)suppressClick=true;
            if(!cancel&&!s.moved&&s.press&&event.pointerType==="touch"){
                // Only a stationary touch activates the catalogue button.
                // Some mobile browsers omit click after a captured scroll.
                const delta=Math.hypot(event.clientX-s.x,event.clientY-s.y);
                suppressClick=true;
                if(delta<6&&s.press.isConnected&&!s.press.disabled){dispatchingTap=true;try{s.press.click();}finally{dispatchingTap=false;}}
                return;
            }
            if(s.axis==="x"){
                if(!cancel&&startMomentum(s,event.timeStamp))return;
                if(s.rail)delete s.rail.dataset.horizontalDragging;
                if(cancel&&s.rail)s.rail.scrollLeft=s.startLeft;
                return;
            }
            if(s.rail)delete s.rail.dataset.horizontalDragging;
            if(cancel&&s.resizing){
                if(s.previous)workspace.style.setProperty("--pattern-preview-dock",s.previous);else workspace.style.removeProperty("--pattern-preview-dock");
                if(!s.priorSized)delete workspace.dataset.dividerSized;
            }
            if(cancel&&s.scroller)s.scroller.scrollTop=s.startScroll;
            const hide=!cancel&&s.moved&&s.excess>=24&&s.height>=s.max-1&&event.clientY>=s.footer-36;
            if(!cancel&&!hide&&s.moved&&startMomentum(s,event.timeStamp))return;
            delete workspace.dataset.dividerDragging;
            if(hide)collapseRef.current?.();
            if(s.resizing||hide||cancel)settle();
        };
        const up=(e:PointerEvent)=>finish(e);
        const cancel=(e:PointerEvent)=>finish(e,true);
        const lost=(e:PointerEvent)=>{if(e.target===root)finish(e,true);};
        const click=(e:MouseEvent)=>{if(suppressClick&&!dispatchingTap){suppressClick=false;e.preventDefault();e.stopImmediatePropagation();}};
        root.addEventListener("touchstart",startTopTouch,{passive:true});
        root.addEventListener("touchend",endTopTouch,{passive:true});
        root.addEventListener("touchcancel",endTopTouch,{passive:true});
        root.addEventListener("pointerdown",down);
        root.addEventListener("pointermove",move,{passive:false});
        root.addEventListener("pointerup",up);
        root.addEventListener("pointercancel",cancel);
        root.addEventListener("lostpointercapture",lost);
        const keyboard=()=>{stopMomentum();suppressClick=false;};
        const stopOnOutside=(event:PointerEvent)=>{if(!root.contains(event.target as Node))stopMomentum();};
        const stopOnWheel=()=>stopMomentum();
        workspace.addEventListener("pointerdown",stopOnOutside,true);
        root.addEventListener("wheel",stopOnWheel,{passive:true});
        root.addEventListener("keydown",keyboard,true);
        root.addEventListener("click",click,true);
        return()=>{
            endTopTouch();nativeObserver.disconnect();workspace.removeEventListener("k52-dock-settled",updateNativePrint);delete workspace.dataset.nativePrintScroll;
            root.removeEventListener("touchstart",startTopTouch);root.removeEventListener("touchend",endTopTouch);root.removeEventListener("touchcancel",endTopTouch);
            stopMomentum();workspace.removeEventListener("pointerdown",stopOnOutside,true);root.removeEventListener("wheel",stopOnWheel);
            if(g){cancelAnimationFrame(g.raf);if(g.rail)delete g.rail.dataset.horizontalDragging;delete workspace.dataset.dividerDragging;workspace.dispatchEvent(new Event("k52-dock-settled"));}
            root.removeEventListener("pointerdown",down);root.removeEventListener("pointermove",move);
            root.removeEventListener("pointerup",up);root.removeEventListener("pointercancel",cancel);
            root.removeEventListener("lostpointercapture",lost);root.removeEventListener("click",click,true);root.removeEventListener("keydown",keyboard,true);
        };
    },[isDock,preview]);
    function resize(height:number){
        const node=preview.current,workspace=node?.parentElement;if(!node||!workspace)return;
        const css=getComputedStyle(workspace),available=workspace.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
        if(available<=0)return;
        if(isDock){const d=dimensions(workspace,node);height=clamp(height,d.min,d.max);workspace.dataset.dividerSized="true";}
        workspace.style.setProperty(property,`${clamp(height/available*100,0,100)}%`);
    }
    return <div ref={handle} className={styles.divider} role="separator" aria-orientation="horizontal"
        aria-label="Высота 3D и лекал" aria-controls={sheet?"k52-model-preview k52-bottom-sheet":"k52-model-preview k52-pattern-editor"}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={`3D занимает ${value}% рабочей области`} tabIndex={0}
        onPointerDown={event=>{
            if(isDock||event.button!==0||!preview.current)return;
            event.currentTarget.focus({preventScroll:true});event.currentTarget.setPointerCapture(event.pointerId);
            legacy.current={id:event.pointerId,y:event.clientY,height:preview.current.clientHeight,previous:preview.current.parentElement?.style.getPropertyValue(property)??""};
        }}
        onPointerMove={event=>{const s=legacy.current;if(s?.id===event.pointerId)resize(s.height+event.clientY-s.y);}}
        onPointerUp={()=>legacy.current=null}
        onPointerCancel={()=>{const s=legacy.current;legacy.current=null;if(s)preview.current?.parentElement?.style.setProperty(property,s.previous);}}
        onDoubleClick={()=>{const workspace=preview.current?.parentElement;workspace?.style.removeProperty(property);if(workspace)delete workspace.dataset.dividerSized;}}
        onKeyDown={event=>{
            if(onCollapse&&event.key==="Enter"){event.preventDefault();onCollapse();return;}
            const height=preview.current?.clientHeight??0,step=event.shiftKey?60:20;
            const targets:Partial<Record<string,number>>={ArrowUp:height-step,ArrowDown:height+step,Home:0,End:Infinity};
            const target=targets[event.key];if(target===undefined)return;event.preventDefault();resize(target);
        }}>
        {onCollapse?<span aria-hidden="true"/>:<GripHorizontal size={23} aria-hidden="true"/>}
    </div>;
}
