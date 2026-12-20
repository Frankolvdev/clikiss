import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {ADULT_POLICY_VERSION} from '../shared/adult-consent.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),actor=randomUUID(),people=Array.from({length:145},()=>randomUUID()),tag='qaqueue'+randomUUID().slice(0,8),password='QA-'+randomUUID()+'!';
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000}});
async function addPeople(ids){await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") SELECT id,\'QA queue \'||right(id,8),id||\'@example.test\',true,now(),now() FROM unnest($1::text[]) id',[ids]);await db.query("INSERT INTO profiles(user_id,name,published,birth_date,location,radar_visible,latitude,longitude) SELECT id,'QA queue '||right(id,8),true,'1990-01-01',$2,true,19.43,-99.13 FROM unnest($1::text[]) id",[ids,tag]);}
async function directory(unseen=true){const response=await context.request.get(origin+'/api/v1/profiles?'+new URLSearchParams({location:tag,...(unseen?{unseen:'1'}:{})}));assert.equal(response.status(),200);return response.json();}
async function pass(ids){if(ids.length)await db.query("INSERT INTO profile_interests(user_id,target_id,kind) SELECT $1,id,'pass' FROM unnest($2::text[]) id ON CONFLICT(user_id,target_id) DO UPDATE SET kind='pass'",[actor,ids]);}
try{
 await addPeople([actor,...people]);await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),actor,await hashPassword(password)]);
 await db.query('INSERT INTO preferences(user_id,location) VALUES($1,$2)',[actor,tag]);
 let signed;for(let attempt=0;attempt<6;attempt++){signed=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email:actor+'@example.test',password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);
 assert.equal((await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:ADULT_POLICY_VERSION}})).status(),200);
 const initial=await directory(false);assert.equal(initial.length,100);const liked=initial[0].id,seen=new Set(initial.map(row=>row.id));await pass(initial.slice(1).map(row=>row.id));await db.query("INSERT INTO profile_interests(user_id,target_id,kind) VALUES($1,$2,'like')",[actor,liked]);
 const conversation=randomUUID();await db.query("INSERT INTO conversations(id,user_low,user_high,kind) VALUES($1,$2,$3,'match')",[conversation,...[actor,liked].sort()]);await db.query("INSERT INTO messages(id,conversation_id,sender_id,body) VALUES($1,$2,$3,'QA preserved conversation')",[randomUUID(),conversation,actor]);
 const remaining=await directory();assert.equal(remaining.length,45,'Visited profiles must be filtered before ranking/LIMIT so the other 45 remain available.');assert(remaining.every(row=>!seen.has(row.id)));
 assert.equal((await context.request.get(origin+'/api/v1/profiles?unseen=invalid')).status(),400);
 const guest=await browser.newContext();assert.equal((await guest.request.post(origin+'/api/v1/interests',{headers:{Origin:origin},data:{kind:'reset-passes'}})).status(),401);await guest.close();
 assert.equal((await context.request.get(origin+'/api/v1/profiles/'+liked+'?unseen=1')).status(),200,'Direct profile access must remain available for likes and chats.');
 const page=await context.newPage();let calls=0;page.on('request',request=>{const url=new URL(request.url());if(url.pathname==='/api/v1/profiles'&&url.searchParams.get('unseen')==='1')calls++;});
 await page.goto(origin);await page.locator('.experience-connections').click();await page.locator('.profile-card-wrap').waitFor();
 await page.locator('.filter-panel').getByLabel('Hasta').selectOption('50');await db.query("UPDATE profiles SET name='Zeta Queue' WHERE user_id=$1",[actor]);await page.evaluate(()=>window.dispatchEvent(new CustomEvent('conecta-chat-event',{detail:{type:'account'}})));await page.locator('.sidebar-profile .user-avatar').getByText('Z',{exact:true}).waitFor();assert.equal(await page.locator('.filter-panel').getByLabel('Hasta').inputValue(),'50','Account updates must preserve the discovery filters currently selected by the user.');
 const last=remaining.at(-1);await pass(remaining.slice(0,-1).map(row=>row.id));const accountDirectory=page.waitForResponse(async response=>{const url=new URL(response.url());if(url.pathname!=='/api/v1/profiles'||url.searchParams.get('unseen')!=='1'||response.status()!==200)return false;const rows=await response.json();return rows.length===1&&rows[0].id===last.id;});await page.evaluate(()=>window.dispatchEvent(new CustomEvent('conecta-chat-event',{detail:{type:'account'}})));await accountDirectory;
 await page.locator('.profile-card-wrap h2').filter({hasText:last.name}).waitFor();
 const extra=Array.from({length:8},()=>randomUUID());people.push(...extra);await addPeople(extra);
 const skipped=page.waitForResponse(response=>response.url().endsWith('/api/v1/interests')&&response.request().postDataJSON()?.kind==='pass');await page.getByRole('button',{name:/^Pasar a /}).click();assert.equal((await skipped).status(),200);
 const refreshed=await directory();assert.equal(refreshed.length,8);await page.locator('.profile-card-wrap h2').filter({hasText:new RegExp(refreshed.map(row=>row.name).join('|'),'i')}).waitFor();
 await pass(refreshed.map(row=>row.id));await page.evaluate(()=>window.dispatchEvent(new CustomEvent('conecta-chat-event',{detail:{type:'account'}})));await page.getByText('No hay más perfiles por ahora',{exact:true}).waitFor();
 await page.waitForTimeout(500);const idle=calls;await page.waitForTimeout(1000);assert.equal(calls,idle,'An exhausted queue must not continuously reload.');
 await db.query("INSERT INTO profile_interests(user_id,target_id,kind) VALUES($1,$2,'pass')",[people[0],people[1]]);
 const reset=page.waitForResponse(response=>response.url().endsWith('/api/v1/interests')&&response.request().postDataJSON()?.kind==='reset-passes');await page.getByRole('button',{name:'Ampliar búsqueda',exact:true}).click();assert.equal((await reset).status(),200);await page.locator('.profile-card-wrap').waitFor();
 const state=await (await context.request.get(origin+'/api/v1/me')).json();assert.equal(state.passedIds.length,0);assert(state.likedIds.includes(liked));assert(state.likedProfiles.some(row=>row.id===liked));assert(state.matchIds.includes(liked));assert.equal((await db.query('SELECT count(*)::int AS n FROM messages WHERE conversation_id=$1',[conversation])).rows[0].n,1);
 assert.equal((await context.request.post(origin+'/api/v1/interests',{headers:{Origin:origin},data:{kind:'reset-passes'}})).status(),200,'Resetting already-cleared passes must be idempotent.');
 assert.equal((await db.query("SELECT count(*)::int AS n FROM profile_interests WHERE user_id=$1 AND kind='pass'",[people[0]])).rows[0].n,1,'Resetting passes must affect only the signed-in account.');
 await pass(initial.slice(1).map(row=>row.id));const nearby=await context.request.get(origin+'/api/v1/nearby?'+new URLSearchParams({lat:'19.43',lng:'-99.13',radius:'1',mode:'connections',location:tag,unseen:'1'}));assert.equal(nearby.status(),200);const nearbyPeople=await nearby.json();assert.equal(nearbyPeople.length,53);assert(nearbyPeople.every(row=>!seen.has(row.id)));
 console.log('PASS: discovery and nearby skip interacted profiles before LIMIT; unseen queue refills after a swipe and account sync; exhaustion has no loop; resetting passes preserves likes and other accounts.');
}finally{await browser.close();await db.query('DELETE FROM audit_events WHERE actor_id=$1',[actor]);await db.query('DELETE FROM rate_limits WHERE actor_id=$1',[actor]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[[actor,...people]]);await db.end();}
