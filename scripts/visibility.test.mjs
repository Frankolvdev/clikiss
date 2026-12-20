import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import nextEnv from '@next/env';
import {rankVisibility,visibilityWeight} from '../shared/discovery-ranking.mjs';
import {commerceReadiness,assertCommercePayments,COMMERCE_TERMS_VERSION} from '../shared/commerce-environment.mjs';
import {lockWallet,creditWallet,purchaseBenefit,walletSummary,refundBenefit} from '../shared/centenario-wallet.mjs';
import {PayPalRestClient,PayPalSandboxClient} from '../shared/paypal-sandbox.mjs';
import {webhookConfigurationHash,verifiedWebhookDate} from '../shared/commerce-evidence.mjs';
import {updateVisibilitySettings} from '../shared/visibility-settings.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);

test('Weighted distribution reserves free opportunities, never stacks bonuses and treats equivalent boosts equally',()=>{
 let random=1234567;const next=()=>{random=(1664525*random+1013904223)>>>0;return (random+.5)/4294967296;};
 const totals={free:0,vip:0,plus:0,featured:0};
 for(let turn=0;turn<1000;turn++){
  const people=Array.from({length:350},(_,index)=>({id:String(index),kind:index<200?'free':index<250?'vip':index<300?'plus':'featured',bonus:index<200?0:index<250?1:2,uniform:next()}));
  const chosen=rankVisibility(people);assert.equal(chosen.length,100);assert.equal(new Set(chosen.map(item=>item.id)).size,100);assert(chosen.filter(item=>!item.bonus).length>=25);
  for(const item of chosen)totals[item.kind]++;
 }
 assert(totals.plus>totals.vip*1.15);assert(Math.abs(totals.plus-totals.featured)/totals.plus<.1);
 assert.equal((visibilityWeight({bonus:1})-1)/(visibilityWeight({bonus:2})-1),.5);
 assert.equal(rankVisibility([{id:'only',bonus:0,uniform:.5}]).length,1);
});
test('Production payments need explicit configuration; sandbox client cannot address production',async()=>{
 const env={PAYPAL_ENVIRONMENT:'live',PAYPAL_CLIENT_ID:'qa',PAYPAL_CLIENT_SECRET:'qa'};
 assert.equal(commerceReadiness(env).paymentsEnabled,false);assert.throws(()=>assertCommercePayments(env),error=>error.code==='PAYMENTS_DISABLED');
 assert.throws(()=>new PayPalSandboxClient({env}),error=>error.code==='SANDBOX_ONLY');
 Object.assign(env,{PAYPAL_WEBHOOK_ID:'qa',COMMERCE_PAYMENTS_ENABLED:'true',COMMERCE_TERMS_VERSION,APP_URL:'https://example.test'});assert.equal(commerceReadiness(env).paymentsEnabled,true);
 let host;await new PayPalRestClient({env,fetcher:async url=>{host=new URL(url).host;return Response.json({access_token:'qa'});}}).token();assert.equal(host,'api-m.paypal.com');
 env.COMMERCE_TERMS_VERSION='old';assert.equal(commerceReadiness(env).paymentsEnabled,false);
 const evidence={webhook_verified_at:new Date(),webhook_config_hash:webhookConfigurationHash(env)};assert(verifiedWebhookDate(evidence,env));assert.equal(verifiedWebhookDate(evidence,{...env,PAYPAL_CLIENT_ID:'another-application'}),null);assert.equal(verifiedWebhookDate(evidence,{...env,PAYPAL_WEBHOOK_ID:''}),null);
});
test('Production economy starts empty; visibility requires real identity/photo, expires, avoids useless sales and respects restrictions',async()=>{
 assert(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname));const db=new Pool({connectionString:process.env.DATABASE_URL}),client=await db.connect();
 async function person(){const id=randomUUID(),session=randomUUID(),asset=randomUUID();await client.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'QA visibility\',$2,true,now(),now())',[id,id+'@example.test']);await client.query("INSERT INTO profiles(user_id,name,gem,published,birth_date) VALUES($1,'QA visibility','quartz',true,'1990-01-01')",[id]);await client.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[id]);await client.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '1 year',now()+interval '1 year')",[session,id]);await client.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[id,session]);await client.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,review_state,review_session_id,participants_declared,participant_count,approved_participants_revision) VALUES($1,$2,$3,'image/webp',100,'ready','approved',$4,true,0,0)",[asset,id,'qa-visibility-'+asset,session]);await client.query('UPDATE profiles SET avatar_id=$2 WHERE user_id=$1',[id,asset]);await lockWallet(client,id);await creditWallet(client,id,{key:randomUUID(),amount:5000,source:'purchased',description:'QA isolated fixture'});return id;}
 const bonus=async id=>Number((await client.query('SELECT discovery_bonus($1) AS n',[id])).rows[0].n);
 try{
  await client.query('BEGIN');const regular=await person(),premium=await person(),admin=await person();
  assert.equal(await bonus(regular),0);await purchaseBenefit(client,regular,'vip-30',randomUUID());assert.equal(await bonus(regular),1);
  const featured=await purchaseBenefit(client,regular,'featured-30m',randomUUID());assert.equal(await bonus(regular),2,'VIP plus featured uses the larger bonus, not the sum.');assert(new Date(featured.expires_at)-new Date()<31*60000);
  const settings=(await client.query('SELECT * FROM visibility_settings WHERE id')).rows[0];
  const change={enabled:false,boostExtra:Number(settings.boost_extra),freePercent:settings.free_percent,rotationMinutes:settings.rotation_minutes,revision:settings.revision};
  await assert.rejects(updateVisibilitySettings(client,change),error=>error.code==='ACTIVE_PROMOTIONS');
  await assert.rejects(updateVisibilitySettings(client,{...change,enabled:true,boostExtra:.5}),error=>error.code==='ACTIVE_PROMOTIONS');
  await refundBenefit(client,featured.id,admin,'QA featured cancellation');assert.equal(await bonus(regular),1);
  await updateVisibilitySettings(client,change);assert.equal(await bonus(regular),0);
  await assert.rejects(updateVisibilitySettings(client,change),error=>error.code==='SETTINGS_CHANGED');
  await updateVisibilitySettings(client,{...change,enabled:true,revision:change.revision+1});assert.equal(await bonus(regular),1);
  await purchaseBenefit(client,premium,'vip-plus-30',randomUUID());assert.equal(await bonus(premium),2);await assert.rejects(purchaseBenefit(client,premium,'featured-30m',randomUUID()),error=>error.code==='ALREADY_INCLUDED');
  await client.query("UPDATE identity_verifications SET valid_until=now()-interval '1 second' WHERE user_id=$1",[premium]);assert.equal(await bonus(premium),0);
  await client.query("UPDATE media_assets SET review_state='pending' WHERE owner_id=$1",[regular]);assert.equal(await bonus(regular),0);
  const earned=await person();await client.query("INSERT INTO vip_trajectory_states(user_id,level) VALUES($1,'vip')",[earned]);await client.query("UPDATE reputation_queue SET due_at=now()+interval '1 hour' WHERE user_id=$1",[earned]);assert.equal(await bonus(earned),1,'Earned VIP gets the same half boost without buying membership.');
  await client.query("UPDATE vip_trajectory_states SET level='vip-plus' WHERE user_id=$1",[earned]);assert.equal(await bonus(earned),2);await client.query('UPDATE reputation_queue SET due_at=now() WHERE user_id=$1',[earned]);assert.equal(await bonus(earned),0,'A queued review change invalidates the cached trajectory boost.');
  const publicBalance=(await walletSummary(client,regular)).purchased;
  await client.query('SET LOCAL search_path=commerce_live,public');await lockWallet(client,regular);assert.equal((await walletSummary(client,regular)).total,0);assert.equal((await client.query('SELECT environment FROM wallets WHERE user_id=$1',[regular])).rows[0].environment,'live');
  assert.equal((await client.query("SELECT wallet_has_benefit($1,'vip') AS active",[regular])).rows[0].active,false,'Sandbox membership cannot become production membership.');
  await creditWallet(client,regular,{key:randomUUID(),amount:100,source:'purchased',description:'QA production-isolation fixture'});assert.equal((await walletSummary(client,regular)).purchased,100);
  await client.query('SET LOCAL search_path=public');assert.equal((await walletSummary(client,regular)).purchased,publicBalance,'Production writes do not alter sandbox balances.');
  await client.query('UPDATE profiles SET avatar_id=NULL WHERE user_id=$1',[regular]);await client.query('DELETE FROM media_assets WHERE owner_id=$1',[regular]);await client.query('DELETE FROM "user" WHERE id=$1',[regular]);
  const retained=(await client.query('SELECT frozen,closed_at FROM commerce_live.wallets WHERE user_id=$1',[regular])).rows[0];assert(retained?.frozen&&retained.closed_at,'Deleting the account closes the production wallet without erasing its movements.');
  assert.equal((await client.query('SELECT count(*)::int AS n FROM commerce_live.wallet_movements WHERE user_id=$1',[regular])).rows[0].n,1);
 }finally{await client.query('ROLLBACK');client.release();await db.end();}
});
