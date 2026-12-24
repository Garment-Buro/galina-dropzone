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
const target="/constructor?mode=partner&productId=6&preview=k52";
const token=randomBytes(24).toString("base64url");
const cookieKey="collaba_phone_preview";
const expires=Date.now()+3*60*60*1000;
const allowedApi=new Set(["/api/partner/session","/api/customer","/api/k52/pattern","/api/health","/api/delivery/config"]);
function equal(a,b){if(typeof a!=="string")return false;const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function allowPath(p){
    return p==="/constructor" || allowedApi.has(p) || p.startsWith("/_next/static/") ||
       p.startsWith("/_next/image") || p.startsWith("/gb-constructor/") ||
       (!p.startsWith("/api/")&&!p.startsWith("/admin")&&!p.startsWith("/production")&&!p.startsWith("/checkout")&&/\.(?:png|jpe?g|webp|svg|ico|woff2?|ttf|bin|gltf|glb|mp4|json|css|js)$/i.test(p));
}
const server=http.createServer((req,res)=>{
    const remote=(req.socket.remoteAddress||"").replace(/^::ffff:/,"");
    if(Date.now()>expires||!remote.startsWith(subnet)||req.headers.host!==host+":"+port){res.writeHead(403);res.end("Private QA only");return;}
    let url;try{url=new URL(req.url,origin);}catch{res.writeHead(400);res.end();return;}
    if(req.method==="GET"&&url.pathname==="/"&&equal(url.searchParams.get("key"),token)){
        res.writeHead(303,{"Location":target,"Set-Cookie":cookieKey+"="+token+"; Path=/; HttpOnly; SameSite=Lax; Max-Age=10800","Cache-Control":"no-store","Referrer-Policy":"no-referrer"});res.end();return;
    }
    const cookies=(req.headers.cookie||"").split(";").map(x=>x.trim());
    const auth=cookies.find(x=>x.startsWith(cookieKey+"="))?.slice(cookieKey.length+1);
    if(!equal(auth,token)){res.writeHead(403,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"});res.end("Open the private preview link again.");return;}
    const maskPost=req.method==="POST"&&url.pathname==="/api/k52/print-mask"&&url.search===""&&req.headers.origin===origin&&
        req.headers["content-type"]==="image/png"&&/^\d+$/.test(req.headers["content-length"]||"")&&Number(req.headers["content-length"])<=4*1024*1024;
    if(url.origin!==origin || (url.pathname==="/_next/image" && !/^\/(?!\/)/.test(url.searchParams.get("url")||"")) ||
       (url.pathname==="/constructor"&&(url.searchParams.get("preview")!=="k52"||url.searchParams.get("productId")!=="6")) ||
       (!maskPost&&(!["GET","HEAD"].includes(req.method)||!allowPath(url.pathname)))||(req.headers.origin&&req.headers.origin!==origin)||
       (req.headers["sec-fetch-site"]==="cross-site"&&url.pathname!=="/constructor")){
       res.writeHead(403,{"Cache-Control":"no-store"});res.end("This preview is read-only.");return;
    }
    const headers={...req.headers,host:"127.0.0.1:"+upstreamPort,"sec-fetch-site":"same-origin"};
    headers.cookie=cookies.filter(x=>!x.startsWith(cookieKey+"=")).join("; ");
    if(headers.origin)headers.origin=upstream;
    if(headers.referer)headers.referer=headers.referer.startsWith(origin)?headers.referer.replace(origin,upstream):upstream+target;
    for(const k of ["connection","upgrade","proxy-connection","te","transfer-encoding","forwarded","x-forwarded-host","x-forwarded-for"])delete headers[k];
    const request=http.request({hostname:"127.0.0.1",port:upstreamPort,path:url.pathname+url.search,method:req.method,headers,timeout:30000},up=>{
        const out={...up.headers,"Referrer-Policy":"no-referrer","Cache-Control":"no-store"};
        if(typeof out.location==="string"&&out.location.startsWith(upstream))out.location=out.location.replace(upstream,origin);
        delete out.connection;delete out["transfer-encoding"];
        res.writeHead(up.statusCode||502,out);up.pipe(res);
    });
    request.on("timeout",()=>request.destroy(Error("upstream timeout")));
    request.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end("Local QA server unavailable");});
    if(maskPost){req.on("aborted",()=>request.destroy());req.pipe(request);}else request.end();
});
// Only Next's development HMR WebSocket is proxied, with the same private-network gate.
server.on("upgrade",(req,socket,head)=>{
    const reject=()=>socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    const remote=(req.socket.remoteAddress||"").replace(/^::ffff:/,"");
    const cookies=(req.headers.cookie||"").split(";").map(x=>x.trim());
    const auth=cookies.find(x=>x.startsWith(cookieKey+"="))?.slice(cookieKey.length+1);
    let url;try{url=new URL(req.url,origin);}catch{reject();return;}
    if(Date.now()>expires||!remote.startsWith(subnet)||req.headers.host!==host+":"+port||req.headers.origin!==origin||
        !equal(auth,token)||url.origin!==origin||url.pathname!=="/_next/hmr"){reject();return;}
    const headers={...req.headers,host:"127.0.0.1:"+upstreamPort,origin:upstream,connection:"Upgrade",upgrade:"websocket",
        cookie:cookies.filter(x=>!x.startsWith(cookieKey+"=")).join("; "), "sec-fetch-site":"same-origin"};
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
server.listen(port,host,()=>console.log("PHONE PREVIEW "+origin+"/?key="+token+" (3h; private network only; no order submission)"));
const timer=setTimeout(()=>server.close(()=>process.exit(0)),3*60*60*1000);timer.unref();
for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>server.close(()=>process.exit(0)));
