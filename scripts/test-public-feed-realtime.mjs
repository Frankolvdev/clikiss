import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {chromium} from 'playwright';
import WebSocket from 'ws';
import sharp from 'sharp';
import nextEnv from '@next/env';
import {putMedia,removeMedia} from '../shared/media-storage.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000',endpoint=process.env.NEXT_PUBLIC_REALTIME_URL??'ws://127.0.0.1:3001/realtime';
if(![origin,endpoint,process.env.DATABASE_URL].every(url=>['localhost','127.0.0.1'].includes(new URL(url).hostname))||process.env.S3_BUCKET)throw Error('Local services and storage only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),owner=randomUUID(),session=randomUUID(),asset=randomUUID(),post=randomUUID(),tag='QA live feed '+randomUUID().slice(0,8);
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext(),frames=[],sockets=[];
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function open(protocol='clikiss-public-v1',socketOrigin=origin){
 const socket=new WebSocket(endpoint,protocol,{origin:socketOrigin});sockets.push(socket);socket.on('error',()=>{});return socket;
}
function frame(socket,type){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{socket.off('message',receive);reject(Error('Missing public WebSocket '+type));},6000);function receive(raw){const event=JSON.parse(raw);if(event.type===type){clearTimeout(timer);socket.off('message',receive);resolve(event);}}socket.on('message',receive);});}
try{
 const socket=open();socket.on('message',raw=>frames.push(JSON.parse(raw)));await frame(socket,'ready');await delay(400);
 const invalid=open('clikiss-public-v1','https://invalid.example');assert.equal(await new Promise(resolve=>invalid.once('unexpected-response',(_request,response)=>{response.resume();invalid.terminate();resolve(response.statusCode);})),401);
 const writeSocket=open();await frame(writeSocket,'ready');const closed=new Promise(resolve=>writeSocket.once('close',resolve));writeSocket.send('{"type":"subscribe","userId":"anyone"}');assert.equal(await closed,1008);
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[owner,tag,owner+'@example.test']);
 await db.query("INSERT INTO profiles(user_id,name,published,birth_date) VALUES($1,$2,true,'1990-01-01')",[owner,tag]);
 await db.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[owner]);
 await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,valid_until) VALUES($1,$2,'approved','QA',now()+interval '1 day',now()+interval '1 year')",[session,owner]);
 await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[owner,session]);
 const bytes=await sharp({create:{width:120,height:160,channels:3,background:'#aa3355'}}).png().toBuffer();await putMedia(asset,bytes,'image/png');
 const privateStart=frames.filter(event=>event.type==='feed').length;
 await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,participants_declared) VALUES($1,$2,$4,'image/png',$3,'ready',true)",[asset,owner,bytes.length,asset]);
 await db.query("INSERT INTO posts(id,author_id,media_id,caption,story,created_at) VALUES($1,$2,$3,$4,false,'2098-01-01')",[post,owner,asset,tag]);
 await db.query("INSERT INTO account_notifications(user_id,event_key,kind,title,body,link) VALUES($1,$2,'identity-approved','QA private notice','Private fixture','/?verification=return')",[owner,randomUUID()]);
 await delay(500);assert.equal(frames.filter(event=>event.type==='feed').length,privateStart,'Private uploads and account notices must not invalidate the public feed.');
 await context.addInitScript(()=>{const Native=WebSocket;window.__qaPublicReady=false;window.WebSocket=class extends Native{constructor(url,protocols){super(url,protocols);this.addEventListener('message',event=>{if(JSON.parse(event.data).type==='ready')window.__qaPublicReady=true;});}};});
 const page=await context.newPage();let calls=0;page.on('request',request=>{if(/\/api\/v1\/(feed\?|stories$)/.test(request.url()))calls++;});
 await page.goto(origin);await page.waitForFunction(()=>window.__qaPublicReady);await page.getByRole('button',{name:/Momentos/}).first().click();await page.locator('.social-feed').waitFor();await delay(500);
 const captionElement=value=>page.locator('article.feed-post').filter({hasText:value});
 const approval=frame(socket,'feed');await db.query("UPDATE media_assets SET review_state='approved',review_session_id=$2,approved_participants_revision=participants_revision WHERE id=$1",[asset,session]);assert.deepEqual(await approval,{type:'feed'});await captionElement(tag).waitFor();
 await delay(700);const idleCalls=calls;await delay(16200);assert.equal(calls,idleCalls,'An idle public feed must not poll every 15 seconds.');
 const caption=tag+' updated';await db.query('UPDATE posts SET caption=$2 WHERE id=$1',[post,caption]);await captionElement(caption).waitFor();
 await delay(300);const rollbackFrames=frames.length,transaction=await db.connect();try{await transaction.query('BEGIN');await transaction.query('UPDATE posts SET hidden_at=now() WHERE id=$1',[post]);await transaction.query('ROLLBACK');}finally{transaction.release();}
 await delay(450);assert.equal(frames.length,rollbackFrames,'Rolled-back public changes must not emit events.');
 await db.query('UPDATE posts SET hidden_at=now() WHERE id=$1',[post]);await captionElement(caption).waitFor({state:'hidden'});
 await db.query('UPDATE posts SET hidden_at=NULL WHERE id=$1',[post]);await captionElement(caption).waitFor();
 await db.query("UPDATE identity_verifications SET status='declined' WHERE user_id=$1",[owner]);await captionElement(caption).waitFor({state:'hidden'});
 await db.query("UPDATE identity_verifications SET status='approved',valid_until=now()+interval '1 year' WHERE user_id=$1",[owner]);await captionElement(caption).waitFor();
 await db.query('UPDATE profiles SET published=false WHERE user_id=$1',[owner]);await captionElement(caption).waitFor({state:'hidden'});
 await db.query('UPDATE profiles SET published=true WHERE user_id=$1',[owner]);await captionElement(caption).waitFor();
 await db.query("UPDATE identity_verifications SET valid_until=now()+interval '4 seconds' WHERE user_id=$1",[owner]);
 await captionElement(caption).waitFor({state:'hidden',timeout:9000});
 await db.query("UPDATE identity_verifications SET valid_until=now()+interval '1 year' WHERE user_id=$1",[owner]);await captionElement(caption).waitFor();
 await db.query("UPDATE identity_submissions SET valid_until=now()+interval '4 seconds' WHERE id=$1",[session]);
 await captionElement(caption).waitFor({state:'hidden',timeout:9000});
 await db.query("UPDATE identity_submissions SET valid_until=now()+interval '1 year' WHERE id=$1",[session]);await captionElement(caption).waitFor();
 await db.query("UPDATE posts SET story=true,publication_started_at=now(),expires_at=now()+interval '4 seconds' WHERE id=$1",[post]);
 const storyButton=page.locator('.feed-stories .story-ring').filter({hasText:new RegExp(tag,'i')});await storyButton.waitFor();await storyButton.waitFor({state:'hidden',timeout:9000});
 await db.query('DELETE FROM posts WHERE id=$1',[post]);assert.equal((await db.query('SELECT 1 FROM public_feed_visibility WHERE post_id=$1',[post])).rowCount,0);
 assert(frames.every(event=>['ready','feed'].includes(event.type)&&Object.keys(event).length===1),'Public sockets must never receive private fields or account events.');
 console.log('PASS: anonymous WebSocket feed, origin/read-only enforcement, no private upload/notification leakage, approval/hiding/identity/profile updates, rollback, real identity/story expiry and no idle HTTP polling.');
}finally{
 for(const socket of sockets)socket.terminate();await browser.close();await db.query('DELETE FROM posts WHERE author_id=$1',[owner]);await db.query('DELETE FROM audit_events WHERE actor_id=$1',[owner]);await db.query('DELETE FROM "user" WHERE id=$1',[owner]);await removeMedia(asset);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[asset]);await db.end();
}
