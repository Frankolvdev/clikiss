import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {creditWallet,purchaseBenefit} from '../shared/centenario-wallet.mjs';
import {ADULT_POLICY_VERSION} from '../shared/adult-consent.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)||(process.env.PAYPAL_ENVIRONMENT??'sandbox')!=='sandbox')throw Error('Local sandbox only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),actor=randomUUID(),candidates=['quartz','ruby','diamond'].map(gem=>({id:randomUUID(),gem})),ids=[actor,...candidates.map(row=>row.id)],tag='qaadvanced'+randomUUID().slice(0,8),password='QA-'+randomUUID()+'!';
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000}});
try{
 for(const row of [{id:actor,gem:'quartz'},...candidates]){await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[row.id,'QA '+row.gem+' '+tag,row.id+'@example.test']);await db.query("INSERT INTO profiles(user_id,name,gem,published,birth_date,location) VALUES($1,$2,$3,true,'1990-01-01',$4)",[row.id,'QA '+row.gem+' '+tag,row.gem,tag]);}
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),actor,await hashPassword(password)]);
 await db.query("INSERT INTO preferences(user_id,gem,location) VALUES($1,'quartz',$2)",[actor,tag]);
 const client=await db.connect();try{await client.query('BEGIN');await creditWallet(client,actor,{key:randomUUID(),amount:100,source:'purchased',description:'QA isolated sandbox credit'});await purchaseBenefit(client,actor,'filters-7',randomUUID());await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 let signed;for(let attempt=0;attempt<6;attempt++){signed=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email:actor+'@example.test',password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);
 assert.equal((await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:ADULT_POLICY_VERSION}})).status(),200);
 const names=Object.fromEntries((await db.query('SELECT gem,name FROM profiles WHERE user_id=ANY($1::text[])',[candidates.map(row=>row.id)])).rows.map(row=>[row.gem,row.name]));
 const page=await context.newPage();let walletCalls=0;page.on('request',request=>{if(new URL(request.url()).pathname==='/api/v1/wallet'&&request.method()==='GET')walletCalls++;});
 await page.goto(origin);await page.locator('.experience-connections').click();await page.locator('.profile-card-wrap h2').filter({hasText:names.quartz}).waitFor();
 const panel=page.locator('.wallet-advanced');await panel.getByRole('button',{name:'Aplicar filtros avanzados',exact:true}).waitFor();assert.equal(await page.locator('#gem-filter').inputValue(),'quartz');
 // An existing geographic result must not override newly applied paid criteria.
 const nearbyProfile=await (await context.request.get(origin+'/api/v1/profiles/'+candidates[0].id)).json();
 await page.route('https://maps.googleapis.com/**',route=>route.abort());
 await page.route('**/api/v1/nearby?*',route=>route.fulfill({json:[{...nearbyProfile,latitude:19.43,longitude:-99.13}]}));
 await page.locator('.location-toggle').click();await page.getByRole('button',{name:'Buscar aquí',exact:true}).click();await page.locator('.location-footer').getByText(/1 perfiles/).waitFor();
 await panel.getByRole('checkbox',{name:'Rubí',exact:true}).check();await panel.getByRole('checkbox',{name:'Diamante',exact:true}).check();
 const filtered=page.waitForResponse(response=>{const url=new URL(response.url());return url.pathname==='/api/v1/profiles'&&url.searchParams.get('gems')?.includes('ruby')&&url.searchParams.get('gems')?.includes('diamond');});await panel.getByRole('button',{name:'Aplicar filtros avanzados',exact:true}).click();const response=await filtered;assert.equal(response.status(),200);assert.equal((await response.json()).length,2);
 await page.waitForFunction(({ruby,diamond})=>{const heading=document.querySelector('.profile-card-wrap h2')?.textContent??'';return heading.includes(ruby)||heading.includes(diamond)||Array.from(document.querySelectorAll('h3')).some(element=>element.textContent==='No hay más perfiles por ahora');},{ruby:names.ruby,diamond:names.diamond});
 assert.equal(await page.locator('.profile-card-wrap').count(),1,'The free quartz filter must not hide the Ruby/Diamond results returned for the paid selection.');
 const heading=await page.locator('.profile-card-wrap h2').innerText();assert(heading.includes(names.ruby)||heading.includes(names.diamond));
 await panel.getByRole('button',{name:'Limpiar',exact:true}).click();await page.locator('.profile-card-wrap h2').filter({hasText:names.quartz}).waitFor();assert.equal(await page.locator('#gem-filter').inputValue(),'quartz','Clearing advanced criteria must restore the selected free gem.');
 await panel.getByRole('checkbox',{name:'Rubí',exact:true}).check();await panel.getByRole('button',{name:'Aplicar filtros avanzados',exact:true}).click();await page.locator('.profile-card-wrap h2').filter({hasText:names.ruby}).waitFor();
 await db.query("UPDATE wallet_entitlements SET expires_at=now()+interval '4 seconds' WHERE user_id=$1 AND benefit='filters'",[actor]);await page.evaluate(()=>window.dispatchEvent(new Event('clikiss-wallet-updated')));
 await panel.getByRole('button',{name:'Ver beneficios',exact:true}).waitFor({timeout:10000});await page.locator('.profile-card-wrap h2').filter({hasText:names.quartz}).waitFor();
 assert.equal((await context.request.get(origin+'/api/v1/profiles?gems=ruby')).status(),403,'Expired paid filters must be rejected by the server.');
 await page.waitForTimeout(400);const idle=walletCalls;await page.waitForTimeout(1200);assert.equal(walletCalls,idle,'Expired filters must not cause repeated wallet refreshes.');
 await db.query("UPDATE wallet_entitlements SET expires_at=now()+interval '1 day' WHERE user_id=$1 AND benefit='filters'",[actor]);await page.evaluate(()=>window.dispatchEvent(new Event('clikiss-wallet-updated')));await panel.getByRole('button',{name:'Aplicar filtros avanzados',exact:true}).waitFor();
 await panel.getByRole('button',{name:'Aplicar filtros avanzados',exact:true}).click();await page.locator('.profile-card-wrap h2').filter({hasText:names.ruby}).waitFor();
 await db.query('UPDATE wallets SET frozen=true WHERE user_id=$1',[actor]);await page.evaluate(()=>window.dispatchEvent(new Event('clikiss-wallet-updated')));await panel.getByRole('button',{name:'Ver beneficios',exact:true}).waitFor();await page.locator('.profile-card-wrap h2').filter({hasText:names.quartz}).waitFor();assert.equal((await context.request.get(origin+'/api/v1/profiles?gems=ruby')).status(),403);
 console.log('PASS: advanced multiple gems override the free single gem, clearing/expiry/freezing restore it, server permissions are enforced, and expiry causes no refresh loop. Only isolated sandbox credit used.');
}finally{await browser.close();await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM rate_limits WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.end();}
