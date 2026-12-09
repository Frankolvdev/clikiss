import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],password=`Consent-${randomUUID()}!`,hash=await hashPassword(password),browser=await chromium.launch({channel:'msedge',headless:true});
const path='/api/v1/adult-consent';
try{
 for(const saved of [true,false,'legacy']){
  const id=randomUUID(),email=`adult-confirm-${id}@example.test`;ids.push(id);await db.query('INSERT INTO "user"(id,name,email,"emailVerified","emailVerificationRequired","createdAt","updatedAt") VALUES($1,$2,$3,true,false,now(),now())',[id,'QA adult confirmation',email]);await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);
  const context=await browser.newContext();let signed;for(let i=0;i<6;i++){signed=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);
  const options={headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}};
  if(saved===true)assert.equal((await context.request.post(origin+path,options)).status(),200);
  let legacyDate;
  if(saved==='legacy'){
   await db.query("INSERT INTO adult_consents(user_id,policy_version,accepted_at) VALUES($1,'adult-terms-2026-v1',now()-interval '1 day')",[id]);
   await db.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'adult.accept',$1,'{\"version\":\"adult-terms-2026-v1\"}')",[id]);
   legacyDate=(await db.query('SELECT accepted_at FROM adult_consents WHERE user_id=$1',[id])).rows[0].accepted_at;
   assert.equal((await context.request.post(origin+path,{...options,data:{...options.data,termsVersion:'outdated-terms'}})).status(),400);
   assert.equal((await db.query('SELECT 1 FROM legal_acceptances WHERE user_id=$1',[id])).rowCount,0);
  }
  let response=await context.request.get(origin+path);assert.equal(response.status(),200,await response.text());assert.equal((await response.json()).accepted,saved===true);
  const page=await context.newPage();let posts=0;page.on('request',request=>{if(request.url().endsWith(path)&&request.method()==='POST')posts++;});
  // A service outage must not be interpreted as a missing acceptance.
  await page.route('**'+path,route=>route.fulfill({status:503,json:{message:'QA temporary outage'}}));
  await page.goto(origin);const modal=page.locator('.adult-confirmation');await modal.getByRole('button',{name:'Reintentar consulta',exact:true}).waitFor();assert.equal(await modal.locator('input[type=checkbox]').count(),0);assert.equal(posts,0);
  await page.unroute('**'+path);await modal.getByRole('button',{name:'Reintentar consulta',exact:true}).click();
  if(saved===true){await modal.waitFor({state:'hidden'});assert.equal(posts,0);}
  else{
   const consent=modal.getByRole('checkbox');await consent.waitFor();if(saved==='legacy')await modal.getByRole('heading',{name:'Actualizamos nuestros documentos legales'}).waitFor();assert.equal(await modal.getByRole('button',{name:'Confirmar y continuar',exact:true}).isEnabled(),false);await consent.check();
   let fail=true;await page.route('**'+path,route=>route.request().method()==='POST'&&fail?route.fulfill({status:503,json:{message:'QA save unavailable'}}):route.continue());
   await modal.getByRole('button',{name:'Confirmar y continuar',exact:true}).click();await modal.getByRole('alert').getByText('QA save unavailable',{exact:true}).waitFor();assert(await modal.isVisible());assert.equal((await db.query('SELECT 1 FROM legal_acceptances WHERE user_id=$1',[id])).rowCount,0);
   fail=false;await modal.getByRole('button',{name:'Confirmar y continuar',exact:true}).click();await modal.waitFor({state:'hidden'});await page.unroute('**'+path);
  }
  const beforeReload=posts,loaded=page.waitForResponse(response=>response.url().endsWith(path)&&response.status()===200);await page.reload();await loaded;await page.locator('.app-splash').waitFor({state:'hidden'});assert.equal(await modal.isVisible(),false);assert.equal(posts,beforeReload);assert.equal((await db.query("SELECT count(*)::int AS count FROM audit_events WHERE actor_id=$1 AND action='adult.accept'",[id])).rows[0].count,saved==='legacy'?2:1);
  assert.equal((await db.query('SELECT 1 FROM legal_acceptances WHERE user_id=$1',[id])).rowCount,1);
  if(saved==='legacy')assert.equal(+(await db.query('SELECT accepted_at FROM adult_consents WHERE user_id=$1',[id])).rows[0].accepted_at,+legacyDate);
  // A single transient failure is recovered automatically without reopening the agreement.
  let calls=0;await page.route('**'+path,route=>++calls===1?route.fulfill({status:503,json:{message:'QA one-time outage'}}):route.continue());
  const recovered=page.waitForResponse(async response=>response.url().endsWith(path)&&response.status()===200);await page.reload();await recovered;assert.equal(await modal.isVisible(),false);assert.equal(posts,beforeReload);await page.unroute('**'+path);
  await context.close();
 }
 console.log('PASS: real saved/missing consent lookup, outage distinguished from missing acceptance, retry recovery without duplicate acceptance, failed save retained, successful consent persisted after reload, one audit entry, automatic transient-error recovery.');
}finally{await browser.close();await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.end();}
