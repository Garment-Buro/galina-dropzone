/* QA-only private LAN preview. One stateless image mask POST, never orders, admin or payments. */
const http=require("node:http");
const os=require("node:os");
const {randomBytes,timingSafeEqual}=require("node:crypto");
const [host,portText,upText]=process.argv.slice(2);
const port=Number(portText),upstreamPort=Number(upText);
if(!/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)||!Object.values(os.networkInterfaces()).flat().some(x=>x?.address===host&&x.family==="IPv4")||
   !Number.isInteger(port)||port<1024||port>65535||!Number.isInteger(upstreamPort)||upstreamPort<1024||upstreamPort>65535||port===upstreamPort||upstreamPort===3001)throw Error("Use an existing private 192.168.x.x adapter and distinct QA ports.");
const config=Object.values(os.networkInterfaces()).flat().find(x=>x?.address===host);
if(config.netmask!=="255.255.255.0")throw Error("Expected a /24 private network.");
const subnet=host.split(".").slice(0,3).join(".")+".";
const origin="http://"+host+":"+port, upstream="http://127.0.0.1:"+upstreamPort;
const constructor="/constructor?mode=partner&productId=6&preview=k52&chooseBlank=1";
const target=process.argv.includes("--home")?"/gb-home":constructor;
const token=randomBytes(24).toString("base64url");
const cookieKey="collaba_phone_preview_"+port;
const expires=Date.now()+3*60*60*1000;
// Safari can drop cookies on a plain HTTP local address. Grant a temporary
// device session only after a valid access key, scoped to this LAN IP + browser.
const deviceSessions=new Map();
const deviceKey=req=>(req.socket.remoteAddress||"").replace(/^::ffff:/,"")+"|"+String(req.headers["user-agent"]||"");
const deviceActive=req=>{
    const key=deviceKey(req),until=deviceSessions.get(key)||0;
    if(until<=Date.now()){deviceSessions.delete(key);return false;}
    deviceSessions.set(key,Math.min(expires,Date.now()+30*60*1000));return true;
};
const allowedApi=new Set(["/api/partner/session","/api/customer","/api/k52/pattern","/api/health","/api/delivery/config","/api/gb-preview/event-chat"]);
function equal(a,b){if(typeof a!=="string")return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function allowPath(p){
    return p==="/constructor" || p==="/gb-home" || allowedApi.has(p) || p.startsWith("/_next/static/") ||
       p.startsWith("/_next/image") || p.startsWith("/gb-constructor/") ||
       (!p.startsWith("/api/")&&!p.startsWith("/admin")&&!p.startsWith("/production")&&!p.startsWith("/checkout")&&/\.(?:png|jpe?g|webp|svg|ico|woff2?|ttf|bin|gltf|glb|mp4|json|css|js)$/i.test(p));
}
const MASK_LIMIT=4*1024*1024;
async function boundedMaskBody(req){
    const chunks=[];let total=0;
    for await(const chunk of req){total+=chunk.length;if(total>MASK_LIMIT)throw Error("size");chunks.push(chunk);}
    if(total<32)throw Error("size");
    const buffer=Buffer.concat(chunks,total);
    if(buffer.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")throw Error("png");
    return buffer;
}
const server=http.createServer(async(req,res)=>{
    const remote=(req.socket.remoteAddress||"").replace(/^::ffff:/,"");
    if(Date.now()>expires||!remote.startsWith(subnet)||req.headers.host!==host+":"+port){res.writeHead(403);res.end("Private QA only");return;}
    let url;try{url=new URL(req.url,origin);}catch{res.writeHead(400);res.end();return;}
    if(req.method==="GET"&&((url.pathname==="/"&&equal(url.searchParams.get("key"),token))||equal(url.pathname,"/open/"+token))){
        // Establish first-party cookie on a real document before navigating, not in a cross-site redirect.
        deviceSessions.set(deviceKey(req),Math.min(expires,Date.now()+30*60*1000));
        const cookie=cookieKey+"="+token+"; Path=/; HttpOnly; SameSite=Lax; Max-Age=10800";
        res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Set-Cookie":cookie,"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"});
        res.end('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ателье Коллаба</title><body style="background:#202326;color:#fff;font:16px system-ui;display:grid;place-items:center;min-height:90vh;margin:0"><a style="color:#ffdc68;padding:18px" href="'+target+'">Открыть конструктор</a><script>setTimeout(()=>location.replace('+JSON.stringify(target)+'),220)</script></body></html>');return;
    }
    // Direct constructor entry: do not redirect before Safari actually opens the page.
    const directEntry=req.method==="GET"&&(url.pathname==="/gb-home"||(url.pathname==="/constructor"&&url.searchParams.get("productId")==="6"&&url.searchParams.get("preview")==="k52"))&&equal(url.searchParams.get("key"),token);
    if(directEntry){
        deviceSessions.set(deviceKey(req),Math.min(expires,Date.now()+30*60*1000));
        url.searchParams.delete("key");
        res.setHeader("Set-Cookie",cookieKey+"="+token+"; Path=/; HttpOnly; SameSite=Lax; Max-Age=10800");
        console.log("PREVIEW AUTH direct entry accepted");
    }
    const cookies=(req.headers.cookie||"").split(";").map(x=>x.trim());
    const auth=cookies.find(x=>x.startsWith(cookieKey+"="))?.slice(cookieKey.length+1);
    if(!directEntry&&!equal(auth,token)&&!deviceActive(req)){res.writeHead(403,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"});res.end("Open the private preview link again.");if(url.pathname==="/"||url.pathname==="/constructor"||url.pathname.startsWith("/open/"))console.log("PREVIEW AUTH rejected: "+(auth?"stale cookie":"missing cookie")+", "+(url.pathname.startsWith("/open/")?"entry":url.pathname));return;}
    const candidate=req.method==="POST"&&url.pathname==="/api/k52/print-mask"&&url.search==="";
    const sameOrigin=req.headers.origin===origin||(!req.headers.origin&&
        (req.headers["sec-fetch-site"]==="same-origin"||String(req.headers.referer||"").startsWith(origin+"/")));
    const declared=req.headers["content-length"];
    const acceptableLength=declared===undefined||(/^\d+$/.test(declared)&&Number(declared)>=32&&Number(declared)<=MASK_LIMIT);
    const maskPost=candidate&&sameOrigin&&req.headers["content-type"]==="image/png"&&acceptableLength;
    const chatCandidate=req.method==="POST"&&url.pathname==="/api/gb-preview/event-chat"&&url.search==="";
    const chatPost=chatCandidate&&sameOrigin&&req.headers["content-type"]==="application/json"&&(/^\d+$/.test(declared||"")&&Number(declared)>=4&&Number(declared)<=8192);
    if(candidate&&!maskPost)console.log("MASK POST rejected: origin, content type or length");
    if(url.origin!==origin || (url.pathname==="/_next/image" && !/^\/(?!\/)/.test(url.searchParams.get("url")||"")) ||
       (url.pathname==="/constructor"&&!(
          (url.searchParams.get("productId")==="6"&&url.searchParams.get("preview")==="k52")||
          (["7","8"].includes(url.searchParams.get("productId"))&&url.searchParams.get("preview")==="classic")
       )) ||
       (!maskPost&&!chatPost&&(!["GET","HEAD"].includes(req.method)||!allowPath(url.pathname)))||(req.headers.origin&&req.headers.origin!==origin)||
       (req.headers["sec-fetch-site"]==="cross-site"&&url.pathname!=="/constructor")){
       res.writeHead(403,{"Cache-Control":"no-store"});res.end("This preview is read-only.");return;
    }
    let body;
    if(maskPost){
        try{
            body=await boundedMaskBody(req);
            if(declared!==undefined&&body.length!==Number(declared))throw Error("length");
        }catch{console.log("MASK POST rejected: invalid bounded PNG");if(!res.destroyed){res.writeHead(413);res.end("Invalid image.");}return;}
    }
    if(chatPost){
        try{const chunks=[];let total=0;for await(const chunk of req){total+=chunk.length;if(total>8192)throw Error("size");chunks.push(chunk);}body=Buffer.concat(chunks,total);if(total!==Number(declared))throw Error("length");}
        catch{if(!res.destroyed){res.writeHead(413);res.end("Invalid message");}return;}
    }
    const headers={...req.headers,host:"127.0.0.1:"+upstreamPort,"sec-fetch-site":"same-origin"};
    if(maskPost||chatPost){headers["content-length"]=String(body.length);headers.origin=upstream;}
    headers.cookie=cookies.filter(x=>!/^collaba_phone_preview(?:_\d+)?=/.test(x)).join("; ");
    if(headers.origin)headers.origin=upstream;
    if(headers.referer)headers.referer=upstream+target;
    for(const k of ["connection","upgrade","proxy-connection","te","transfer-encoding","forwarded","x-forwarded-host","x-forwarded-for"])delete headers[k];
    const request=http.request({hostname:"127.0.0.1",port:upstreamPort,path:url.pathname+url.search,method:req.method,headers,timeout:30000},up=>{
        const out={...up.headers,"Referrer-Policy":"no-referrer","Cache-Control":"no-store"};
        if(typeof out.location==="string"&&out.location.startsWith(upstream))out.location=out.location.replace(upstream,origin);
        delete out.connection;delete out["transfer-encoding"];
        if(maskPost)console.log("MASK POST upstream status "+(up.statusCode||502));
        res.writeHead(up.statusCode||502,out);up.pipe(res);
    });
    request.on("timeout",()=>request.destroy(Error("upstream timeout")));
    request.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end("Local QA server unavailable");});
    if(maskPost||chatPost){res.on("close",()=>{if(!res.writableEnded)request.destroy();});request.end(body);}else request.end();
});
// Only Next's development HMR WebSocket is proxied, with the same private-network gate.
server.on("upgrade",(req,socket,head)=>{
    const reject=()=>socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    const remote=(req.socket.remoteAddress||"").replace(/^::ffff:/,"");
    const cookies=(req.headers.cookie||"").split(";").map(x=>x.trim());
    const auth=cookies.find(x=>x.startsWith(cookieKey+"="))?.slice(cookieKey.length+1);
    let url;try{url=new URL(req.url,origin);}catch{reject();return;}
    if(Date.now()>expires||!remote.startsWith(subnet)||req.headers.host!==host+":"+port||req.headers.origin!==origin||
        (!equal(auth,token)&&!deviceActive(req))||url.origin!==origin||url.pathname!=="/_next/hmr"){reject();return;}
    const headers={...req.headers,host:"127.0.0.1:"+upstreamPort,origin:upstream,connection:"Upgrade",upgrade:"websocket",
        cookie:cookies.filter(x=>!/^collaba_phone_preview(?:_\d+)?=/.test(x)).join("; "), "sec-fetch-site":"same-origin"};
    for(const k of ["forwarded","x-forwarded-host","x-forwarded-for"])delete headers[k];
    const request=http.request({hostname:"127.0.0.1",port:upstreamPort,path:url.pathname+url.search,method:"GET",headers});
    request.on("upgrade",(response,up,extra)=>{
        socket.write("HTTP/1.1 "+response.statusCode+" "+response.statusMessage+"\r\n"+
          response.rawHeaders.reduce((out,k,i)=>out+(i%2===0?k+": ":k+"\r\n"),"")+"\r\n");
        if(extra.length)socket.write(extra);
        if(head.length)up.write(head);
        socket.pipe(up).pipe(socket);
        socket.on("error",()=>up.destroy());up.on("error",()=>socket.destroy());
        socket.on("close",()=>up.destroy());up.on("close",()=>socket.destroy());
    });
    request.on("response",response=>{response.resume();reject();});
    request.on("error",()=>socket.destroy());request.end();
});
server.on("error",e=>{console.error(e.message);process.exitCode=1;});
server.listen(port,host,()=>console.log("PHONE PREVIEW "+origin+target+(target.includes("?")?"&":"?")+"key="+token+" (3h; private network only; no order submission)"));
const timer=setTimeout(()=>server.close(()=>process.exit(0)),3*60*60*1000);timer.unref();
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>server.close(()=>process.exit(0)));
