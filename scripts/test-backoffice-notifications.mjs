import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],entities=[],tag=randomUUID(),password=`QA!${tag}`,hash=await hashPassword(password),browser=await chromium.launch({channel:'msedge',headless:true});
const get=async context=>{const response=await context.request.get(origin+'/api/v1/admin/notifications');assert.equal(response.status(),200,await response.text());return response.json();};
const mark=async(context,data)=>context.request.post(origin+'/api/v1/admin/notifications',{headers:{Origin:origin},data});
try{
 const users=[];
 for(const role of ['admin','moderator','support',null]){
  const id=randomUUID(),email=`backoffice-notices-${id}@example.test`;ids.push(id);
  await db.query('INSERT INTO "user"(id,name,email,"emailVerified","emailVerificationRequired","createdAt","updatedAt") VALUES($1,$2,$3,true,false,now(),now())',[id,'QA notices',email]);await db.query('INSERT INTO profiles(user_id,name) VALUES($1,$2)',[id,'QA notices']);
  await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);if(role)await db.query('INSERT INTO staff_roles VALUES($1,$2)',[id,role]);
  const context=await browser.newContext();let login;for(let i=0;i<6;i++){login=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}});if(login.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(login.status(),200);
  await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}});users.push({id,context});
 }
 const [admin,moderator,support,member]=users;
 assert.equal((await admin.context.request.get(origin+'/api/v1/admin/notifications?before=9999999999999999999')).status(),400);
 assert.equal((await member.context.request.get(origin+'/api/v1/admin/notifications')).status(),403);
 const guest=await browser.newContext();assert.equal((await guest.request.get(origin+'/api/v1/admin/notifications')).status(),401);
 const identity=randomUUID(),media=randomUUID(),post=randomUUID(),comment=randomUUID(),invitation=randomUUID(),review=randomUUID(),report=randomUUID();entities.push(identity,media,post,comment,invitation,review,report);
 await db.query("INSERT INTO identity_submissions(id,user_id,challenge,challenge_expires_at) VALUES($1,$2,'QA',now()+interval '1 day')",[identity,member.id]);
 await db.query("UPDATE identity_submissions SET status='pending',revision=revision+1 WHERE id=$1",[identity]);
 await db.query("UPDATE identity_submissions SET submitted_at=now() WHERE id=$1",[identity]);
 await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status) VALUES($1,$2,$3,'image/jpeg',10,'ready')",[media,member.id,'qa-backoffice/'+media]);
 await db.query('INSERT INTO posts(id,author_id,media_id) VALUES($1,$2,$3)',[post,member.id,media]);
 await db.query("INSERT INTO comments(id,post_id,author_id,body) VALUES($1,$2,$3,'QA pending comment')",[comment,post,member.id]);
 await db.query('INSERT INTO review_invitations(id,owner_id,recipient_id) VALUES($1,$2,$3)',[invitation,admin.id,member.id]);
 await db.query("INSERT INTO reviews(id,invitation_id,body,stars) VALUES($1,$2,'QA pending review',5)",[review,invitation]);
 await db.query("INSERT INTO reports(id,reporter_id,reason) VALUES($1,$2,'QA report')",[report,member.id]);
 const events=(await db.query('SELECT id::text,kind FROM backoffice_notifications WHERE actor_id=$1 ORDER BY id',[member.id])).rows;
 for(const kind of ['user.registered','identity.started','identity.submitted','media.pending','report.created'])assert.equal(events.filter(e=>e.kind===kind).length,1,kind);assert.equal(events.filter(e=>e.kind==='text.pending').length,2);
 const pending=events.find(e=>e.kind==='identity.submitted');
 const transaction=await db.connect();try{await transaction.query('BEGIN');await transaction.query("SELECT emit_backoffice_notification('report.created',$1,$2,$3)",[member.id,report,`qa:${tag}:rollback`]);await transaction.query('ROLLBACK');}finally{transaction.release();}
 assert.equal((await db.query('SELECT 1 FROM backoffice_notifications WHERE event_key=$1',[`qa:${tag}:rollback`])).rowCount,0);
 assert((await get(admin.context)).items.some(item=>item.id===pending.id));assert(!(await get(support.context)).items.some(item=>item.id===pending.id));assert.equal((await mark(support.context,{id:pending.id})).status(),404);
 assert.equal((await mark(admin.context,{id:pending.id})).status(),200);assert((await get(admin.context)).items.find(item=>item.id===pending.id).read_at);assert.equal((await get(moderator.context)).items.find(item=>item.id===pending.id).read_at,null);
 const watermark=(await get(admin.context)).watermark;
 for(let i=0;i<35;i++)await db.query("SELECT emit_backoffice_notification('report.created',$1,$2,$3)",[member.id,report,`qa:${tag}:${i}`]);
 assert.equal((await mark(admin.context,{through:watermark})).status(),200);let inbox=await get(admin.context);assert(inbox.unread>=35);assert.equal(inbox.items.length,30);assert(inbox.next);
 const next=await admin.context.request.get(origin+'/api/v1/admin/notifications?before='+inbox.next);assert.equal(next.status(),200);assert((await next.json()).items.every(item=>BigInt(item.id)<BigInt(inbox.next)));
 await db.query("SELECT emit_backoffice_notification('report.created',$1,$2,$3)",[member.id,report,`qa:${tag}:0`]);assert.equal((await db.query('SELECT count(*)::int AS count FROM backoffice_notifications WHERE event_key=$1',[`qa:${tag}:0`])).rows[0].count,1);
 const page=await admin.context.newPage();await page.goto(origin+'/admin');await page.locator('.admin-shell').waitFor();await page.getByLabel(/Notificaciones del equipo:/).click();await page.locator('.backoffice-inbox li').first().waitFor();
 await page.screenshot({path:'.data/qa/backoffice-notifications-desktop.png'});
 await page.locator('.backoffice-inbox li button').first().click();await page.getByRole('heading',{name:'Reportes',exact:true}).waitFor();
 await page.getByLabel(/Notificaciones del equipo:/).click();await page.getByRole('button',{name:'Marcar todas como leídas',exact:true}).click();await page.locator('.backoffice-inbox>header small').getByText('0 sin leer',{exact:true}).waitFor();
 await page.reload();await page.locator('.admin-shell').waitFor();assert.equal((await get(admin.context)).unread,0);
 await page.setViewportSize({width:390,height:844});await page.getByLabel(/Notificaciones del equipo:/).click();await page.locator('.backoffice-inbox li').first().waitFor();const panel=await page.locator('.backoffice-inbox').boundingBox();assert(panel.x>=0&&panel.x+panel.width<=390,'Mobile inbox must fit the viewport');await page.screenshot({path:'.data/qa/backoffice-notifications-mobile.png'});await page.keyboard.press('Escape');assert.equal(await page.locator('.backoffice-notifications').getAttribute('open'),null);
 console.log('PASS: registration, identity start/submit, media, comments/reviews and reports; deduplication; role restrictions; independent durable reads; cursor pagination; watermark race safety; bell navigation and mark-all persisted after reload.');
}finally{
 await browser.close();await db.query('DELETE FROM reports WHERE reporter_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM reviews WHERE invitation_id=ANY($1::uuid[])',[entities]);await db.query('DELETE FROM posts WHERE author_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.end();
}
