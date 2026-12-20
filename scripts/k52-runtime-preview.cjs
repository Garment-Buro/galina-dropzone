/* Local-only preview; never connects to real payment or production. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),engine=path.join(root,'runtime','k52');
const host='127.0.0.1',appPort=Number(process.env.K52_WEB_PORT||33657),enginePort=Number(process.env.K52_ENGINE_PORT||38657);
if(![appPort,enginePort].every(v=>Number.isSafeInteger(v)&&v>1024&&v<=65535)||appPort===enginePort)throw Error('Choose two different unprivileged ports');
const python=process.env.K52_PYTHON||path.join(engine,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
if(!fs.existsSync(python))throw Error('Install runtime/k52/.venv from runtime/k52/requirements.txt, or point K52_PYTHON to a prepared interpreter.');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'dot-k52-cutter-'));
const db=path.join(home,'isolated.sqlite');
fs.writeFileSync(db,'',{flag:'wx'});
Object.assign(process.env,{DROPZONE_DB_PATH:db,DROPZONE_CHECKOUT_MODE:'demo',K52_PREVIEW_PORT:String(enginePort),K52_QA_APP_PORT:String(appPort),
 DROPZONE_K52_CUT_QA:'0',DROPZONE_K52_PREPAY_QA:'0',DROPZONE_K52_PNG_QA:'0',K52_QA_BICEP:'0',K52_QA_HEM:'0',
 PYTHONDONTWRITEBYTECODE:'1',NEXT_TELEMETRY_DISABLED:'1',NODE_ENV:'development'});
const kp=spawn(python,['-B','-m','k52.web','--port',String(enginePort)],{cwd:engine,windowsHide:true,stdio:'inherit'});
let server;
function stop(code){server?.close();kp.kill();process.exit(code)}
process.once('SIGINT',()=>stop(0));process.once('SIGTERM',()=>stop(0));
kp.once('exit',code=>stop(code||1));kp.once('error',error=>{console.error(error.message);stop(1)});
const next=require('next')({dir:root,dev:true,hostname:host,port:appPort,webpack:true});
next.prepare().then(()=>{
 const handle=next.getRequestHandler(),origin='http://'+host+':'+appPort;
 server=http.createServer((req,res)=>{
   if(req.headers.host!==host+':'+appPort||(req.headers.origin&&req.headers.origin!==origin)||req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403).end();return}
   if(req.url==='/'){res.writeHead(302,{Location:'/constructor?mode=partner&productId=6'}).end();return}
   return handle(req,res);
 });
 server.on('error',error=>{console.error(error.message);stop(1)});
 server.listen(appPort,host,()=>console.log(origin+'/constructor?mode=partner&productId=6'));
}).catch(error=>{console.error(error.message);stop(1)});
