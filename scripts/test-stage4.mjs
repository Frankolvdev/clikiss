import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {localStage2Server} from './local-stage2-server.mjs';
import {lockWallet,creditWallet,purchaseBenefit} from '../shared/centenario-wallet.mjs';
import {COMMERCE_TERMS_VERSION} from '../shared/commerce-environment.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
assert(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname));
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],tag=randomUUID().slice(0,8),interest='qa-visibility-'+tag,password='Stage4-'+randomUUID()+'!',hash=await hashPassword(password);let qa,browser;
const original=(await db.query('SELECT * FROM visibility_settings WHERE id')).rows[0];
async function person(name,{verified=false,role=null,account=false}={}){
 const id=randomUUID();ids.push(id);await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[id,'QA Stage4 '+name+' '+tag,id+'@example.test']);await db.query("INSERT INTO profiles(user_id,name,gem,published,birth_date,interests) VALUES($1,$2,'diamond',true,'1990-01-01',ARRAY[$3])",[id,'QA Stage4 '+name+' '+tag,interest]);
 if(account)await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);if(role)await db.query('INSERT INTO staff_roles(user_id,role) VALUES($1,$2)',[id,role]);
 if(verified){const session=randomUUID(),asset=randomUUID();await db.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[id]);await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '1 year',now()+interval '1 year')",[session,id]);await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[id,session]);await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,review_state,review_session_id,participants_declared,participant_count,approved_participants_revision) VALUES($1,$2,$3,'image/webp',100,'ready','approved',$4,true,0,0)",[asset,id,'qa-stage4-'+asset,session]);await db.query('UPDATE profiles SET avatar_id=$2 WHERE user_id=$1',[id,asset]);}
 return id;
}
async function transaction(callback){const client=await db.connect();try{await client.query('BEGIN');const result=await callback(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
async function fund(id){await transaction(async client=>{await lockWallet(client,id);await creditWallet(client,id,{key:randomUUID(),amount:5000,source:'purchased',description:'QA isolated sandbox credit'});});}
const post=(context,path,data)=>context.request.post(qa.origin+'/api/v1/'+path,{headers:{Origin:qa.origin},data});
async function login(id,width=1440){const context=await browser.newContext({viewport:{width,height:1000}});const response=await context.request.post(qa.origin+'/api/auth/sign-in/email',{headers:{Origin:qa.origin},data:{email:id+'@example.test',password}});assert.equal(response.status(),200);assert.equal((await post(context,'adult-consent',{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'})).status(),200);return context;}
try{
 const a=await person('VIP',{verified:true,account:true}),b=await person('VIP plus',{verified:true}),d=await person('Featured',{verified:true}),administrator=await person('Admin',{role:'admin',account:true});
 for(let index=0;index<125;index++)await person('Free '+index);
 for(const id of [a,b,d,administrator])await fund(id);
 await transaction(async client=>{await purchaseBenefit(client,a,'vip-30',randomUUID());await purchaseBenefit(client,b,'vip-plus-30',randomUUID());await purchaseBenefit(client,d,'featured-30m',randomUUID());await purchaseBenefit(client,administrator,'filters-7',randomUUID());});
 qa=await localStage2Server({PAYPAL_ENVIRONMENT:'sandbox',PAYPAL_CLIENT_ID:'',PAYPAL_CLIENT_SECRET:'',SMTP_HOST:'127.0.0.1',SMTP_PORT:'1025',SMTP_USER:'',SMTP_PASSWORD:''});browser=await chromium.launch({channel:'msedge',headless:true});const ac=await login(a,390),admin=await login(administrator),guest=await browser.newContext();
 const response=await admin.request.get(qa.origin+'/api/v1/profiles?interest='+interest);assert.equal(response.status(),200,await response.text());const profiles=await response.json();assert.equal(profiles.length,100);assert.equal(new Set(profiles.map(profile=>profile.id)).size,100);assert(profiles.every(profile=>profile.interests.includes(interest)));assert(profiles.filter(profile=>profile.visibilitySource==='free').length>=25);
 const bProfile=await (await guest.request.get(qa.origin+'/api/v1/profiles/'+b)).json();assert.equal(Number(bProfile.visibilityBonus),2);assert.equal(bProfile.vipMembershipLevel,'vip-plus');
 const globalDirectory=await (await admin.request.get(qa.origin+'/api/v1/profiles')).json(),listed=new Set(globalDirectory.map(profile=>profile.id)),saved=ids.find(id=>![a,b,d,administrator].includes(id)&&!listed.has(id));assert(saved);
 assert.equal((await post(admin,'interests',{targetId:saved,kind:'like'})).status(),200);const account=await (await admin.request.get(qa.origin+'/api/v1/me')).json();assert(account.likedProfiles.some(profile=>profile.id===saved),'Saved likes must survive rotation outside the discovery page.');
 assert.equal((await post(ac,'admin/commerce',{action:'visibility-settings',enabled:false,boostExtra:2,freePercent:25,rotationMinutes:10,revision:original.revision,reason:'QA unauthorized settings'})).status(),403);
 const state=await (await admin.request.get(qa.origin+'/api/v1/admin/commerce')).json();assert(state.distribution.some(item=>item.selections>0));
 const change={action:'visibility-settings',enabled:false,boostExtra:2,freePercent:25,rotationMinutes:10,revision:state.visibility.revision,reason:'QA temporary visibility configuration'};
 assert.equal((await post(admin,'admin/commerce',change)).status(),409,'An active paid promotion prevents disabling its delivery.');
 const featuredExpiry=(await db.query("SELECT expires_at FROM wallet_entitlements WHERE user_id=$1 AND benefit='featured'",[d])).rows[0].expires_at;
 await db.query("UPDATE wallet_entitlements SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND benefit='featured'",[d]);
 assert.equal((await post(admin,'admin/commerce',change)).status(),200);assert.equal((await post(admin,'admin/commerce',change)).status(),409);
 assert.equal((await post(ac,'wallet',{action:'purchase',productId:'featured-30m',requestKey:randomUUID()})).status(),409);
 const disabled=await (await guest.request.get(qa.origin+'/api/v1/profiles/'+b)).json();assert.equal(Number(disabled.visibilityBonus),0);
 assert.equal((await post(admin,'admin/commerce',{...change,enabled:true,revision:state.visibility.revision+1})).status(),200);
 await db.query("UPDATE wallet_entitlements SET expires_at=$2 WHERE user_id=$1 AND benefit='featured'",[d,featuredExpiry]);
 const page=await ac.newPage();await page.goto(qa.origin+'/?wallet=return');const panel=page.locator('.centenario-wallet');await panel.getByRole('heading',{name:'Mis centenarios',exact:true}).waitFor();await panel.getByRole('button',{name:'Elegir Destacado',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirmar compra',exact:true}).click();await panel.getByText('Beneficio activado. Puede consultar su vigencia y el movimiento en la cartera.',{exact:true}).waitFor();assert.equal(Number((await (await guest.request.get(qa.origin+'/api/v1/profiles/'+a)).json()).visibilityBonus),2);
 await panel.getByRole('heading',{name:'Destacado',exact:true}).locator('xpath=ancestor::article').getByRole('button',{name:'Ya incluido',exact:true}).waitFor();
 await mkdir('.data/qa/stage4',{recursive:true});await panel.screenshot({path:'.data/qa/stage4/featured-mobile.png'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const adminPage=await admin.newPage();await adminPage.goto(qa.origin+'/admin?section=commerce');await adminPage.getByRole('heading',{name:'Distribución de visibilidad',exact:true}).waitFor();await adminPage.screenshot({path:'.data/qa/stage4/visibility-admin.png',fullPage:true});
 for(const slug of ['terms-and-conditions','privacy-policy','cookies-policy','verification-policy','content-policy']){const legal=await guest.request.get(qa.origin+'/'+slug);assert.equal(legal.status(),200);}
 assert.equal((await guest.request.get(qa.origin+'/terms-and-conditions/versions/2026-12-09')).status(),200);
 await db.query("UPDATE wallet_entitlements SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND benefit='featured'",[a]);assert.equal(Number((await (await guest.request.get(qa.origin+'/api/v1/profiles/'+a)).json()).visibilityBonus),1);
 assert.equal((await post(ac,'wallet',{action:'purchase',productId:'special-like',requestKey:randomUUID()})).status(),200);
 assert.equal((await post(ac,'wallet',{action:'special-like',targetId:b,requestKey:randomUUID()})).status(),200);
 await browser.close();browser=null;await qa.stop();qa=null;
 // A second server selects the production economy while keeping new payments disabled.
 qa=await localStage2Server({PAYPAL_ENVIRONMENT:'live',COMMERCE_PAYMENTS_ENABLED:'false',PAYPAL_CLIENT_ID:'qa-not-live',PAYPAL_CLIENT_SECRET:'qa-not-live',PAYPAL_WEBHOOK_ID:'',SMTP_HOST:'127.0.0.1',SMTP_PORT:'1025',SMTP_USER:'',SMTP_PASSWORD:''});browser=await chromium.launch({channel:'msedge',headless:true});const live=await login(a);
 const liveWallet=await (await live.request.get(qa.origin+'/api/v1/wallet')).json();assert.equal(liveWallet.environment,'live');assert.equal(liveWallet.wallet.purchased,0);assert.equal(liveWallet.wallet.entitlements.length,0);assert.equal(liveWallet.paymentsEnabled,false);
 assert.equal((await post(live,'wallet',{action:'initialize'})).status(),503);assert.equal((await post(live,'wallet',{action:'create',packageId:'centenarios-100',requestKey:randomUUID()})).status(),503);
 assert.equal((await post(live,'wallet',{action:'purchase',productId:'special-like',requestKey:randomUUID()})).status(),400);assert.equal((await post(live,'wallet',{action:'purchase',productId:'special-like',requestKey:randomUUID(),acceptTerms:true,termsVersion:'old'})).status(),400);
 assert.equal((await post(live,'wallet',{action:'purchase',productId:'special-like',requestKey:randomUUID(),acceptTerms:true,termsVersion:COMMERCE_TERMS_VERSION})).status(),200);assert.equal((await db.query('SELECT version FROM commerce_live.commerce_acceptances WHERE user_id=$1',[a])).rows[0].version,COMMERCE_TERMS_VERSION);
 const livePage=await live.newPage();await livePage.goto(qa.origin+'/?wallet=return');await livePage.getByRole('button',{name:'Comprar centenarios',exact:true}).waitFor();assert.equal(await livePage.getByRole('button',{name:'Comprar centenarios',exact:true}).isDisabled(),true);await livePage.locator('.centenario-wallet').screenshot({path:'.data/qa/stage4/live-payments-disabled.png'});
 const liveAdmin=await login(administrator);
 assert.equal((await post(liveAdmin,'admin/commerce',{action:'freeze',userId:a,reason:'QA production wallet review'})).status(),200);
 const liveNotice=(await db.query("SELECT event_key FROM account_notifications WHERE user_id=$1 AND title='Cartera en revisión' ORDER BY created_at DESC LIMIT 1",[a])).rows[0];
 assert(liveNotice?.event_key.startsWith('commerce-live:wallet-review:'),'Production admin notices must use the production commerce namespace.');
 assert.equal((await post(liveAdmin,'admin/commerce',{action:'unfreeze',userId:a,reason:'QA production review completed'})).status(),200);
 assert.equal((await post(live,'wallet',{action:'special-like',targetId:b,requestKey:randomUUID()})).status(),200);
 const likeNotices=(await db.query("SELECT event_key FROM account_notifications WHERE user_id=$1 AND event_key=ANY($2::text[])",[b,['special-like:'+a+':'+b,'commerce-live:special-like:'+a+':'+b]])).rows;
 assert.equal(likeNotices.length,2,'A sandbox like must not suppress the notification of a subsequent production like.');
 console.log('PASS stage 4: SQL ranking before LIMIT, free reserve, non-stacking boosts, eligibility/expiry, settings authorization/version checks, metrics, mobile/admin UI, legal URLs/archive, empty production economy, blocked real payments and versioned commercial acceptance. No live PayPal requests.');
}catch(error){console.error('Stage 4 failed:',error);throw error;}finally{
 try{if(browser)await browser.close();}finally{try{
  await db.query('UPDATE visibility_settings SET enabled=$1,boost_extra=$2,free_percent=$3,rotation_minutes=$4,revision=$5,updated_at=$6 WHERE id',[original.enabled,original.boost_extra,original.free_percent,original.rotation_minutes,original.revision,original.updated_at]);
  if(ids.length){await db.query('DELETE FROM commerce_live.wallets WHERE user_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[]) OR target_id=ANY($1::text[])',[ids]);await db.query('UPDATE profiles SET avatar_id=NULL,cover_id=NULL,card_photo_id=NULL WHERE user_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM media_assets WHERE owner_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);}
 }finally{try{await db.end();}finally{if(qa)await qa.stop();}}}
}
