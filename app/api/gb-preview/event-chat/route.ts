import {existsSync,readFileSync,writeFileSync,renameSync} from "node:fs";
import path from "node:path";
export const runtime="nodejs";
export const dynamic="force-dynamic";
type Message={id:string;sender:string;text:string;at:number};
type Store={revision:number;rooms:Record<string,Message[]>};
const ids=new Set(["running","carnival"]),idPattern=/^[a-f0-9]{32}$/;
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
function isolatedFile(){
  const db=process.env.DROPZONE_DB_PATH||"";
  if(process.env.DROPZONE_CHECKOUT_MODE!=="demo"||process.env.DROPZONE_K52_CUT_QA!=="1"||!path.isAbsolute(db)||! /[/\\]dot-k52-cutter-[\w-]+[/\\]isolated\.sqlite$/i.test(db)||!existsSync(db))return null;
  return path.join(path.dirname(db),"event-chat-demo.json");
}
function read(file:string):Store{
  if(!existsSync(file))return {revision:0,rooms:{running:[],carnival:[]}};
  return JSON.parse(readFileSync(file,"utf8")) as Store;
}
export async function GET(req:Request){
  const file=isolatedFile();if(!file)return reply({},404);
  const event=new URL(req.url).searchParams.get("event")||"";if(!ids.has(event))return reply({},400);
  const store=read(file);return reply({revision:store.revision,messages:store.rooms[event]||[]});
}
export async function POST(req:Request){
  const file=isolatedFile();if(!file)return reply({},404);
  const host=req.headers.get("host");
  if(req.headers.get("origin")!=="http://"+host||req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("content-type")!=="application/json")return reply({},403);
  const size=Number(req.headers.get("content-length"));if(!Number.isInteger(size)||size<4||size>8192)return reply({},413);
  let b;try{b=await req.json()}catch{return reply({},400)}
  if(!b||typeof b.event!=="string"||!ids.has(b.event)||typeof b.id!=="string"||!idPattern.test(b.id)||typeof b.sender!=="string"||!idPattern.test(b.sender)||typeof b.text!=="string"||b.text.length>500||!b.text.trim())return reply({},400);
  // Synchronous bounded write in the local QA process; no production DB.
  const store=read(file),messages=store.rooms[b.event]||[];
  const previous=messages.find(m=>m.id===b.id);
  if(previous){if(previous.sender!==b.sender||previous.text!==b.text.trim())return reply({},409);return reply({revision:store.revision,messages});}
  const now=Date.now();if(messages.some(m=>m.sender===b.sender&&now-m.at<350))return reply({},429);
  store.rooms[b.event]=[...messages,{id:b.id,sender:b.sender,text:b.text.trim(),at:now}].slice(-100);store.revision++;
  const tmp=file+".tmp";writeFileSync(tmp,JSON.stringify(store),"utf8");renameSync(tmp,file);
  return reply({revision:store.revision,messages:store.rooms[b.event]});
}
