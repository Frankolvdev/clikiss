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
 for(const role of ['admin',null]){
  const id=randomUUID(),email=`staff-login-${id}@example.test`;ids.push(id);
  await db.query('INSERT INTO "user"(id,name,email,"emailVerified","emailVerificationRequired","createdAt","updatedAt") VALUES($1,$2,$3,true,false,now(),now())',[id,'QA login',email]);
  await db.query('INSERT INTO profiles(user_id,name) VALUES($1,$2)',[id,'QA login']);
  await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);
  if(role)await db.query('INSERT INTO staff_roles VALUES($1,$2)',[id,role]);
  const context=await browser.newContext(),page=await context.newPage();
  await page.goto(origin);await page.locator('.topbar-login').click();await page.locator('input[name=email]').fill(email);await page.locator('input[name=password]').fill(password);await page.locator('.auth-submit').click();
  if(role){await page.waitForURL(url=>url.pathname==='/admin');await page.locator('.admin-shell').waitFor();}
  else{await page.locator('.topbar-login').filter({hasText:'Cerrar sesión'}).waitFor();assert.equal(new URL(page.url()).pathname,'/');}
  const destination=await context.request.get(origin+'/api/v1/auth-destination');assert.equal((await destination.json()).destination,role?'/admin':'/');
  const callback=await context.request.get(origin+'/auth/complete?next=https://example.com',{maxRedirects:0});assert.equal(callback.status(),303);assert.equal(new URL(callback.headers().location).pathname,role?'/admin':'/');
  if(role){
   await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}});
   await page.goto(origin);await page.locator('.topbar-login').filter({hasText:'Cerrar sesión'}).waitFor();assert.equal(new URL(page.url()).pathname,'/');
   let requests=0,toggle=false;
   await page.route('**/api/v1/auth-options',route=>{toggle=!toggle;return route.fulfill({json:{providers:{},requireEmailVerification:toggle}});});
   await page.route('**/api/v1/admin/overview',async route=>{requests++;await new Promise(resolve=>setTimeout(resolve,900));await route.continue().catch(()=>{});});
   await page.addInitScript(()=>{window.__sessionNoise=setInterval(()=>window.dispatchEvent(new Event('conecta-registration-settings')),150);});
   await page.goto(origin+'/admin');await page.locator('.admin-shell').waitFor({timeout:8000});await page.evaluate(()=>clearInterval(window.__sessionNoise));assert(requests<=3,`Access request restarted ${requests} times`);
   await page.unroute('**/api/v1/admin/overview');
   await page.route('**/api/v1/admin/overview',()=>{});
   await page.reload();await page.getByRole('button',{name:'Reintentar',exact:true}).waitFor({timeout:15000});await page.evaluate(()=>clearInterval(window.__sessionNoise));
   await page.unroute('**/api/v1/admin/overview');await page.getByRole('button',{name:'Reintentar',exact:true}).click();await page.locator('.admin-shell').waitFor();
  }
  await context.close();
 }
 console.log('PASS: real UI staff/member login destinations, safe callback, front browsing for staff, slow access with repeated session updates, timeout and retry recovery.');
}finally{await browser.close();await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.end();}
