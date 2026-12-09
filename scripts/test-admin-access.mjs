import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],tag=randomUUID(),password=`QA!${tag}`,hash=await hashPassword(password),browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const users={};for(const kind of ['member-verified','member-unverified','staff-unverified','staff-verified']){
  const id=randomUUID(),email=`admin-access-${kind}-${tag}@example.test`;ids.push(id);await db.query('INSERT INTO "user"(id,name,email,"emailVerified","emailVerificationRequired","createdAt","updatedAt") VALUES($1,$2,$3,true,false,now(),now())',[id,'QA '+kind,email]);await db.query('INSERT INTO profiles(user_id,name) VALUES($1,$2)',[id,'QA '+kind]);await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);if(kind.startsWith('staff'))await db.query("INSERT INTO staff_roles VALUES($1,'admin')",[id]);
  const context=await browser.newContext();let signed;for(let i=0;i<6;i++){signed=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);assert.equal((await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}})).status(),200);
  if(kind.endsWith('unverified'))await db.query('UPDATE "user" SET "emailVerified"=false WHERE id=$1',[id]);users[kind]={id,context};
 }
 for(const kind of ['member-verified','member-unverified']){
  const {context}=users[kind];for(const section of ['overview','user-management','identity-review','settings']){const response=await context.request.get(origin+'/api/v1/admin/'+section);assert.equal(response.status(),403);const body=await response.json();assert.equal(body.code,'STAFF_ROLE_REQUIRED');assert(!body.message.includes('Confirma'));}
  const page=await context.newPage();await page.addInitScript(()=>{window.__adminLeak={email:false,shell:false};new MutationObserver(()=>{window.__adminLeak.email||=document.body?.textContent?.includes('Confirma tu correo para acceder a administración.')??false;window.__adminLeak.shell||=Boolean(document.querySelector('.admin-shell'));}).observe(document,{subtree:true,childList:true,characterData:true});});await page.goto(origin+'/admin?section=identity-review');await page.waitForURL(url=>url.pathname==='/',{timeout:15000});assert.deepEqual(await page.evaluate(()=>window.__adminLeak),{email:false,shell:false});assert.equal(await page.locator('.admin-shell').count(),0);
 }
 const unverified=users['staff-unverified'];let response=await unverified.context.request.get(origin+'/api/v1/admin/overview');assert.equal(response.status(),403);assert.equal((await response.json()).code,'STAFF_EMAIL_REQUIRED');const staffPage=await unverified.context.newPage();await staffPage.goto(origin+'/admin');await staffPage.getByRole('button',{name:'Confirmar correo',exact:true}).waitFor();assert.equal(new URL(staffPage.url()).pathname,'/admin');assert.equal(await staffPage.locator('.admin-shell').count(),0);
 await db.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1',[unverified.id]);await staffPage.reload();await staffPage.locator('.admin-shell').waitFor();
 const verified=users['staff-verified'];response=await verified.context.request.get(origin+'/api/v1/admin/overview');assert.equal(response.status(),200);assert.equal((await response.json()).role,'admin');const verifiedPage=await verified.context.newPage();await verifiedPage.goto(origin+'/admin');await verifiedPage.locator('.admin-shell').waitFor();await db.query('DELETE FROM staff_roles WHERE user_id=$1',[verified.id]);await verifiedPage.getByRole('button',{name:'Actualizar',exact:true}).click();await verifiedPage.waitForURL(url=>url.pathname==='/',{timeout:15000});
 const guest=await browser.newContext();assert.equal((await guest.request.get(origin+'/api/v1/admin/overview')).status(),401);
 console.log('PASS: members with confirmed/unconfirmed email denied before email checks and redirected without staff UI flash; real staff still require confirmed email; verified staff access and revoked-role redirect preserved.');
}finally{await browser.close();await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.end();}
