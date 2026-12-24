import { spawn } from "node:child_process";
import path from "node:path";
import { existsSync } from "node:fs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const max=4*1024*1024;
let active=false;
const fail=(status:number)=>new Response(null,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){
    const python=process.env.K52_QA_SEGMENT_PYTHON,model=process.env.K52_QA_SEGMENT_MODEL;
    if(process.env.DROPZONE_CHECKOUT_MODE!=="demo"||process.env.DROPZONE_K52_CUT_QA!=="1"||
        !python||!model||!path.isAbsolute(python)||!path.isAbsolute(model)||!existsSync(python)||!existsSync(model))return fail(404);
    const host=request.headers.get("host"),origin=request.headers.get("origin");
    if(origin!=="http://"+host || request.headers.get("sec-fetch-site")==="cross-site")return fail(403);
    const len=Number(request.headers.get("content-length"));
    if(request.headers.get("content-type")!=="image/png"||!Number.isInteger(len)||len<32||len>max)return fail(413);
    if(active)return fail(429);
    active=true;
    try{
        const input=Buffer.from(await request.arrayBuffer());
        if(input.length!==len||input.length>max||input.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")return fail(400);
        const script=path.join(process.cwd(),"lib","server","k52-segment.py");
        const png=await new Promise<Buffer>((resolve,reject)=>{
            const child=spawn(python,[script,model],{windowsHide:true,stdio:["pipe","pipe","pipe"]});
            const chunks:Buffer[]=[];let total=0;let done=false;
            const finish=(err?:Error)=>{if(done)return;done=true;clearTimeout(timer);request.signal.removeEventListener("abort",cancel);
                if(err){child.kill();reject(err);}else resolve(Buffer.concat(chunks));};
            const cancel=()=>finish(Error("cancelled"));
            const timer=setTimeout(()=>finish(Error("timeout")),24000);
            request.signal.addEventListener("abort",cancel,{once:true});
            child.stdout.on("data",(buf:Buffer)=>{total+=buf.length;if(total>max)finish(Error("size"));else chunks.push(buf);});
            child.stderr.resume();child.on("error",finish);child.stdin.on("error",finish);
            child.on("close",code=>finish(code===0&&total>32?undefined:Error("inference")));
            if(request.signal.aborted)cancel();else child.stdin.end(input);
        });
        return new Response(new Uint8Array(png),{headers:{"Content-Type":"image/png","Cache-Control":"no-store","X-K52-Model":"u2netp-qa"}});
    }catch{return fail(422);}
    finally{active=false;}
}
