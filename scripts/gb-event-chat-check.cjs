const {webkit,chromium,expect}=require('@playwright/test');const assert=require('node:assert/strict');const os=require('node:os'),path=require('node:path');
(async()=>{const wb=await webkit.launch({headless:true}),cb=await chromium.launch({channel:'msedge',headless:true});try{
 const url=process.env.GB_CHAT_URL||'http://127.0.0.1:33673/gb-home';
 const a=await wb.newPage({viewport:{width:390,height:711},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const b=await cb.newPage({viewport:{width:320,height:640},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const errors=[];for(const p of [a,b])p.on('pageerror',e=>errors.push(String(e)));
 const open=async(p,id='carnival')=>{await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await expect(p.locator('[data-edge=left]')).toHaveAttribute('data-source','campaign-snow.png',{timeout:30000});await p.locator('[class*="_bentoPagination__"] button').nth(1).tap();await expect(p.locator('[data-bento-active]')).toHaveAttribute('data-bento-active','1');await p.waitForTimeout(500);await p.locator('[data-bento-page="1"] button[class*="_eventRow__"]').nth(id==='carnival'?1:0).tap();await expect(p.locator('[data-event-chat]')).toHaveAttribute('data-event-chat',id);await expect(p.getByText('Обсудите событие',{exact:true})).toBeVisible({timeout:20000}).catch(()=>{});};
 await Promise.all([open(a),open(b)]);
 const message='QA-проверка '+Date.now(),answer=message+' ответ';
 await a.getByRole('textbox',{name:'Сообщение'}).fill(message);await a.getByRole('button',{name:'Отправить сообщение'}).tap();await expect(a.locator('[data-event-chat]').getByText(message,{exact:true})).toBeVisible({timeout:20000});await expect(b.locator('[data-event-chat]').getByText(message,{exact:true})).toBeVisible({timeout:20000});
 await b.getByRole('textbox',{name:'Сообщение'}).fill(answer);await b.getByRole('button',{name:'Отправить сообщение'}).tap();await expect(a.locator('[data-event-chat]').getByText(answer,{exact:true})).toBeVisible({timeout:20000});
 await a.screenshot({path:path.join(os.tmpdir(),'gb-event-chat-webkit-390.png')});await b.screenshot({path:path.join(os.tmpdir(),'gb-event-chat-edge-320.png')});
 const box=await a.locator('[data-event-chat]').boundingBox();console.log('CHAT',box);assert(box.y>225&&box.y+box.height<711-38);
 await a.getByRole('button',{name:'К событиям'}).tap();await expect(a.locator('[data-event-chat]')).toHaveCount(0);await expect(a.locator('[data-bento-active]')).toHaveAttribute('data-bento-active','1');await a.locator('[data-bento-page="1"] button[class*="_eventRow__"]').first().tap();await expect(a.locator('[data-event-chat]')).toHaveAttribute('data-event-chat','running');await expect(a.locator('[data-event-chat]').getByText(message,{exact:true})).toHaveCount(0);await a.getByRole('button',{name:'К событиям'}).tap();
 await a.locator('[data-bento-page="1"] button[class*="_eventRow__"]').nth(1).tap();await expect(a.locator('[data-event-chat]').getByText(message,{exact:true})).toBeVisible();
 assert.deepEqual(errors,[]);console.log('PASS cross-browser chat, room isolation, back and persisted messages',message);
 // Gateway still blocks unauthorized and non-qa paths.
 const origin=new URL(url).origin;if(origin.includes('192.168.')){const unauth=await fetch(origin+'/api/gb-preview/event-chat?event=running');assert.equal(unauth.status,403);const adm=await a.request.get(origin+'/admin');assert.equal(adm.status(),403);}
}finally{await wb.close();await cb.close()}})().catch(e=>{console.error(e);process.exit(1)});
