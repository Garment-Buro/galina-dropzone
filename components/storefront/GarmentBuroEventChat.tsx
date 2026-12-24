"use client";

import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowUp,MessageCircle} from "lucide-react";
import styles from "./GarmentBuroHome.module.css";

export type GBEvent={id:string;name:string;time:string;place:string;image:string};
type Message={id:string;sender:string;text:string;at:number};
const endpoint="/api/gb-preview/event-chat";
const randomId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
function localId(){
  try{const found=localStorage.getItem("gb-event-preview-id");if(found&&/^[a-f0-9]{32}$/.test(found))return found;const id=randomId();localStorage.setItem("gb-event-preview-id",id);return id}catch{return randomId()}
}
export function GarmentBuroEventChat({event,onClose}:{event:GBEvent;onClose:()=>void}){
  const [sender,setSender]=useState(""),[messages,setMessages]=useState<Message[]>([]),[draft,setDraft]=useState(""),[error,setError]=useState(""),[sending,setSending]=useState(false),[loaded,setLoaded]=useState(false);
  const list=useRef<HTMLDivElement>(null),panel=useRef<HTMLElement>(null),close=useRef<HTMLButtonElement>(null),keepBottom=useRef(true);
  const attempt=useRef<{id:string;text:string}|null>(null),latest=useRef<number>(-1);
  useEffect(()=>{setSender(localId());close.current?.focus({preventScroll:true});},[]);
  const apply=(data:Message[])=>{const sc=list.current;if(sc)keepBottom.current=sc.scrollHeight-sc.scrollTop-sc.clientHeight<44;setMessages(data);};
  useEffect(()=>{
    let active=true;let serial=0;let controller:AbortController|null=null;let timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{if(!active)return;const request=++serial;controller=new AbortController();
      try{
        const response=await fetch(endpoint+"?event="+encodeURIComponent(event.id),{cache:"no-store",signal:controller.signal});
        if(!response.ok)throw Error();
        const data=await response.json();
        if(active&&request===serial){if(Number(data.revision)>latest.current){latest.current=Number(data.revision);apply(data.messages);}setLoaded(true);setError(prev=>prev==="Не удалось обновить чат. Повторяем…"?"":prev);}
      }catch{if(active)setError("Не удалось обновить чат. Повторяем…");}
      finally{if(active)timer=setTimeout(poll,1600);}
    };void poll();
    return()=>{active=false;controller?.abort();clearTimeout(timer)};
  },[event.id]);
  useLayoutEffect(()=>{if(keepBottom.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[messages]);
  useEffect(()=>{
    const vv=window.visualViewport;const update=()=>{const el=panel.current;if(!el||!vv)return;const gap=Math.max(0,window.innerHeight-vv.height-vv.offsetTop);el.style.setProperty("--chat-keyboard",gap+"px");el.style.setProperty("--chat-vvh",vv.height+"px");el.dataset.keyboard=String(gap>100);};
    vv?.addEventListener("resize",update);vv?.addEventListener("scroll",update);update();return()=>{vv?.removeEventListener("resize",update);vv?.removeEventListener("scroll",update)};
  },[]);
  const send=async(e:React.FormEvent)=>{e.preventDefault();const value=draft.trim();if(!value||sending||!sender)return;
    const pending=attempt.current?.text===value?attempt.current:{id:randomId(),text:value};attempt.current=pending;setSending(true);setError("");
    try{const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({event:event.id,sender,id:pending.id,text:value})});if(!response.ok)throw Error();const data=await response.json();if(Number(data.revision)>=latest.current){latest.current=Number(data.revision);keepBottom.current=true;setMessages(data.messages);}attempt.current=null;setDraft("");setLoaded(true);}
    catch{setError("Не отправилось. Нажмите ещё раз.");}finally{setSending(false);}
  };
  return <section ref={panel} className={styles.eventChat} data-event-chat={event.id} role="dialog" aria-modal="true" aria-label={"Чат: "+event.name} onKeyDown={e=>{if(e.key==="Escape"){e.stopPropagation();onClose()}}}>
    <img className={styles.eventChatArt} src={event.id==="carnival"?"/gb-home/event-hyro.webp":"/gb-home/"+event.image.replace(".png",".webp")} alt="" draggable={false}/>
    <div className={styles.eventChatShade} aria-hidden="true"/>
    <button className={styles.eventChatHandle} aria-label="Закрыть чат" onClick={onClose}><span/></button>
    <header className={styles.eventChatHeader}>
      <button ref={close} type="button" onClick={onClose} aria-label="К событиям"><ArrowLeft size={18}/></button>
      <div><h2>{event.name}</h2><p>{event.place} · 11 ноября, {event.time}</p></div>
      <span className={styles.eventChatStatus}>Демо</span>
    </header>
    <div className={styles.eventChatMessages} ref={list} role="log" aria-live="polite">
      {!messages.length&&<div className={styles.eventChatIntro}><MessageCircle size={23}/><b>{loaded?"Обсудите событие":"Загружаем чат…"}</b><span>Здесь можно познакомиться и договориться о встрече.</span></div>}
      {messages.map(m=><div key={m.id} className={styles.eventChatMessage} data-own={m.sender===sender}><small>{m.sender===sender?"Вы":"Участник "+m.sender.slice(0,4).toUpperCase()}</small><p>{m.text}</p><time>{new Date(m.at).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}</time></div>)}
    </div>
    {!!error&&<p className={styles.eventChatError} role="status">{error}</p>}
    <form className={styles.eventChatComposer} onSubmit={send}><input aria-label="Сообщение" placeholder="Сообщение" value={draft} maxLength={500} onChange={e=>setDraft(e.target.value)}/><button type="submit" disabled={!draft.trim()||sending||!sender} aria-label="Отправить сообщение"><ArrowUp size={19}/></button></form>
  </section>;
}
