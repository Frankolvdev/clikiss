import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import WebSocket from 'ws';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const processRT=spawn(process.execPath,['scripts/realtime-server.mjs'],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_ENV:'development',APP_URL:origin,REALTIME_HOST:'127.0.0.1',REALTIME_PORT:String(port)}});
const endpoint=`ws://127.0.0.1:${port}/realtime`,db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],sockets=[],password=`WS!${randomUUID()}`,hash=await hashPassword(password),browser=await chromium.launch({channel:'msedge',headless:true});
const publicationAsset=randomUUID(),publicationObject='qa-realtime-'+publicationAsset;
function wait(socket,type){return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{socket.off('message',receive);reject(Error('Missing WebSocket '+type));},6000);function receive(raw){const value=JSON.parse(raw);if(value.type===type){clearTimeout(timeout);socket.off('message',receive);resolve(value);}}socket.on('message',receive);});}
const inbox=async user=>(await user.context.request.get(origin+'/api/v1/notifications')).json();
async function open(user){const response=await user.context.request.post(origin+'/api/v1/realtime-ticket',{headers:{Origin:origin},data:{}});assert.equal(response.status(),200);const socket=new WebSocket(endpoint,['conecta-v1',(await response.json()).ticket],{origin});sockets.push(socket);const events=[];socket.on('message',raw=>events.push(JSON.parse(raw)));await wait(socket,'ready');return {socket,events};}
async function notice(user,title){return (await db.query("INSERT INTO account_notifications(user_id,event_key,kind,title,body,link) VALUES($1,$2,'identity-approved',$3,'QA body','/?verification=return') RETURNING id",[user.id,randomUUID(),title])).rows[0].id;}
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Realtime startup timeout')),10000);processRT.stdout.once('data',()=>{clearTimeout(timer);resolve();});processRT.once('exit',()=>{clearTimeout(timer);reject(Error('Realtime exited'));});});
 const users=[];for(const role of ['admin','moderator','support',null,null]){
  const id=randomUUID(),email=`notification-ws-${id}@example.test`;ids.push(id);await db.query('INSERT INTO "user"(id,name,email,"emailVerified","emailVerificationRequired","createdAt","updatedAt") VALUES($1,$2,$3,true,false,now(),now())',[id,'QA websocket',email]);await db.query('INSERT INTO profiles(user_id,name,synthetic,published) VALUES($1,$2,true,true)',[id,'QA websocket']);await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);if(role)await db.query('INSERT INTO staff_roles VALUES($1,$2)',[id,role]);const context=await browser.newContext();let signed;for(let i=0;i<6;i++){signed=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}});const user={id,context};Object.assign(user,await open(user));users.push(user);
 }
 const [admin,moderator,support,owner,stranger]=users;
 // Browser connections use the isolated realtime process, leaving the user's server alone.
 for(const user of [admin,owner])await user.context.addInitScript(endpoint=>{const Native=window.WebSocket;window.__qaSockets=[];window.__qaEvents=[];window.WebSocket=class extends Native{constructor(url,protocols){super(String(url).includes('/realtime')?endpoint:url,protocols);if(String(url).includes('/realtime'))window.__qaSockets.push(this);}};window.addEventListener('conecta-chat-event',event=>window.__qaEvents.push(event.detail));},endpoint);
 const front=await owner.context.newPage(),panel=await admin.context.newPage();let frontCalls=0,adminCalls=0;front.on('request',request=>{if(request.url().endsWith('/api/v1/notifications')&&request.method()==='GET')frontCalls++;});panel.on('request',request=>{if(request.url().includes('/api/v1/admin/notifications')&&request.method()==='GET')adminCalls++;});await Promise.all([front.goto(origin),panel.goto(origin+'/admin')]);await panel.locator('.admin-shell').waitFor();await Promise.all([front,panel].map(page=>page.waitForFunction(()=>window.__qaEvents.some(event=>event.type==='sync'))));
 const delivered=wait(owner.socket,'notification'),before=stranger.events.length;const first=await notice(owner,'QA instant account notice');await delivered;assert.equal(stranger.events.slice(before).filter(event=>event.type==='notification').length,0);assert.deepEqual(owner.events.findLast(event=>event.type==='notification'),{type:'notification'});
 await front.getByRole('button',{name:'Notificaciones',exact:true}).click();await front.getByText('QA instant account notice',{exact:true}).waitFor();
 const read=wait(owner.socket,'notification');await owner.context.request.post(origin+'/api/v1/notifications',{headers:{Origin:origin},data:{id:first}});await read;assert((await inbox(owner)).items.find(item=>item.id===first).read_at);
 // Wallet and benefit changes have their own account event, without creating an inbox item.
 await db.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING',[owner.id]);
 const accountUpdate=wait(owner.socket,'account'),strangerAccountBefore=stranger.events.filter(event=>event.type==='account').length;
 await db.query('UPDATE wallets SET frozen=true WHERE user_id=$1',[owner.id]);
 assert.deepEqual(await accountUpdate,{type:'account'});
 await front.waitForFunction(()=>window.__qaEvents.some(event=>event.type==='account'));
 assert.equal(stranger.events.filter(event=>event.type==='account').length,strangerAccountBefore,'Account updates must not reach unrelated users.');
 const restored=wait(owner.socket,'account');await db.query('UPDATE wallets SET frozen=false WHERE user_id=$1',[owner.id]);await restored;
 const accountCount=owner.events.filter(event=>event.type==='account').length,rolledBack=await db.connect();
 try{await rolledBack.query('BEGIN');await rolledBack.query('UPDATE wallets SET frozen=true WHERE user_id=$1',[owner.id]);await rolledBack.query('ROLLBACK');}finally{rolledBack.release();}
 await new Promise(resolve=>setTimeout(resolve,150));assert.equal(owner.events.filter(event=>event.type==='account').length,accountCount,'Rolled back wallet changes must not notify clients.');
 // Processing and participation changes update private lists without ten-second polling.
 let publicationCalls=0;front.on('request',request=>{if(request.url().endsWith('/api/v1/publications')&&request.method()==='GET')publicationCalls++;});
 await front.evaluate(()=>window.dispatchEvent(new Event('clikiss-open-publications')));
 const publications=front.locator('.publication-center');await publications.getByRole('heading',{name:'Tus publicaciones y participaciones',exact:true}).waitFor();
 const mediaAdded=wait(owner.socket,'account'),unrelatedBefore=support.events.filter(event=>event.type==='account').length;
 await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,participants_revision) VALUES($1,$2,$3,'image/webp',100,'processing',1)",[publicationAsset,owner.id,publicationObject]);
 await mediaAdded;await publications.getByText('Procesando archivo…',{exact:true}).waitFor();
 const participantAdded=wait(stranger.socket,'account'),ownerInvitation=wait(owner.socket,'account');
 await db.query('INSERT INTO content_participants(asset_id,user_id,declaration_revision) VALUES($1,$2,1)',[publicationAsset,stranger.id]);
 await Promise.all([participantAdded,ownerInvitation]);
 const processingFailed=wait(owner.socket,'account'),participantProcessing=wait(stranger.socket,'account');
 await db.query("UPDATE media_assets SET status='failed' WHERE id=$1",[publicationAsset]);await Promise.all([processingFailed,participantProcessing]);
 await publications.getByText('No se pudo procesar el archivo.',{exact:true}).waitFor();
 assert.equal(support.events.filter(event=>event.type==='account').length,unrelatedBefore,'Private publication changes must not be broadcast to unrelated accounts.');
 const reviewedParticipant=wait(owner.socket,'account');await db.query("UPDATE content_participants SET status='declined' WHERE asset_id=$1 AND user_id=$2",[publicationAsset,stranger.id]);await reviewedParticipant;
 await publications.getByText(/Participación rechazada · Identidad pendiente$/).waitFor();
 const identitySession=randomUUID();
 await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '5 seconds',now()+interval '1 day')",[identitySession,stranger.id]);
 const verifiedParticipant=wait(owner.socket,'account');
 await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '5 seconds')",[stranger.id,identitySession]);await verifiedParticipant;
 await publications.getByText(/Participación rechazada · Identidad verificada$/).waitFor();
 await publications.getByText(/Participación rechazada · Identidad pendiente$/).waitFor({timeout:8000});
 const boAdmin=wait(admin.socket,'admin-notification'),boModerator=wait(moderator.socket,'admin-notification'),supportAt=support.events.length;
 await db.query("SELECT emit_backoffice_notification('identity.submitted',$1,$2,$3)",[owner.id,randomUUID(),randomUUID()]);await Promise.all([boAdmin,boModerator]);assert.equal(support.events.slice(supportAt).filter(event=>event.type==='admin-notification').length,0);
 await panel.getByLabel(/Notificaciones del equipo:/).click();await panel.getByText('Identidad pendiente de revisión',{exact:true}).first().waitFor();
 // Reading in a different tab/session updates the current user's other sockets only.
 const all=(await admin.context.request.get(origin+'/api/v1/admin/notifications')).json();const current=await all,readBackoffice=wait(admin.socket,'admin-notification');await admin.context.request.post(origin+'/api/v1/admin/notifications',{headers:{Origin:origin},data:{through:current.watermark}});await readBackoffice;await panel.locator('.backoffice-inbox>header small').getByText('0 sin leer',{exact:true}).waitFor();
 const transaction=await db.connect(),count=owner.events.filter(event=>event.type==='notification').length;try{await transaction.query('BEGIN');await transaction.query("INSERT INTO account_notifications(user_id,event_key,kind,title,body,link) VALUES($1,$2,'qa','Rollback','QA','/')",[owner.id,randomUUID()]);await transaction.query('ROLLBACK');}finally{transaction.release();}await new Promise(resolve=>setTimeout(resolve,150));assert.equal(owner.events.filter(event=>event.type==='notification').length,count);
 // Existing chat delivery, typing and read receipts keep using the same socket.
 const conversation=randomUUID();await db.query("INSERT INTO conversations(id,user_low,user_high,kind) VALUES($1,LEAST($2::text,$3::text),GREATEST($2::text,$3::text),'match')",[conversation,owner.id,stranger.id]);const message=randomUUID(),received=wait(stranger.socket,'message');assert.equal((await owner.context.request.post(origin+'/api/v1/messages/'+stranger.id,{headers:{Origin:origin},data:{id:message,text:'QA live chat'}})).status(),200);await received;const typing=wait(stranger.socket,'typing');await owner.context.request.post(origin+'/api/v1/messages/'+stranger.id+'/typing',{headers:{Origin:origin},data:{typing:true}});await typing;const seen=wait(owner.socket,'read');await stranger.context.request.post(origin+'/api/v1/messages/'+owner.id+'/read',{headers:{Origin:origin},data:{messageId:message}});await seen;
 // A missed notification is recovered by sync when the browser reconnects.
 await front.getByRole('button',{name:'Cerrar notificaciones',exact:true}).click();await front.evaluate(()=>window.__qaSockets.at(-1).close());await front.waitForFunction(()=>window.__qaSockets.at(-1).readyState===3);const recoveredDirectory=front.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/profiles'&&response.request().method()==='GET'&&response.status()===200);await notice(owner,'QA notification while offline');await front.waitForFunction(()=>window.__qaSockets.at(-1).readyState===1);await recoveredDirectory;await front.getByRole('button',{name:'Notificaciones',exact:true}).click();await front.getByText('QA notification while offline',{exact:true}).waitFor();
 // No ten-/twenty-second HTTP inbox polling, including while both bells are open.
 await new Promise(resolve=>setTimeout(resolve,800));const idleFront=frontCalls,idleAdmin=adminCalls,idlePublications=publicationCalls;await new Promise(resolve=>setTimeout(resolve,21500));assert.equal(frontCalls,idleFront,'Front inbox polled while idle');assert.equal(adminCalls,idleAdmin,'Backoffice inbox polled while idle');assert.equal(publicationCalls,idlePublications,'Private publications polled while idle');
 await db.query('DELETE FROM staff_roles WHERE user_id=$1',[admin.id]);const revokedAt=admin.events.length,moderatorEvent=wait(moderator.socket,'admin-notification');await db.query("SELECT emit_backoffice_notification('identity.submitted',$1,$2,$3)",[owner.id,randomUUID(),randomUUID()]);await moderatorEvent;assert.equal(admin.events.slice(revokedAt).filter(event=>event.type==='admin-notification').length,0);
 const closed=new Promise(resolve=>stranger.socket.once('close',code=>{assert.equal(code,4401);resolve();}));await db.query('UPDATE profiles SET suspended_at=now() WHERE user_id=$1',[stranger.id]);await notice(owner,'QA session validation');await closed;
 console.log('PASS: targeted account/staff WebSocket delivery, role isolation and revocation, payload privacy, cross-tab read sync, transaction rollback, live browser bells without idle polling, reconnect recovery, chat messages/typing/receipts, suspended-session closure.');
}finally{await browser.close();for(const socket of sockets)socket.terminate();await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[publicationObject]);await db.end();processRT.kill('SIGTERM');}
