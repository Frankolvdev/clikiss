import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import nextEnv from '@next/env';
import {lockWallet,creditWallet,purchaseBenefit,walletSummary,settleExpiry,refundBenefit,awardMilestones} from '../shared/centenario-wallet.mjs';
import {reconcileOrder,applyOrderReversal,syncRefund,verifyPaypalWebhook,syncDispute} from '../shared/centenario-payments.mjs';
import {claimReferral} from '../shared/centenario-rewards.mjs';
import {commerceSandbox} from '../shared/commerce-catalog.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);

test('Sandbox commerce rejects production and untrusted webhook signatures',async()=>{
 assert.throws(()=>commerceSandbox({PAYPAL_ENVIRONMENT:'live'}),error=>error.code==='SANDBOX_ONLY');
 const before=process.env.PAYPAL_WEBHOOK_ID;process.env.PAYPAL_WEBHOOK_ID='QA-WEBHOOK';
 try{
  await assert.rejects(verifyPaypalWebhook(new Request('http://localhost'),{},{}),error=>error.code==='INVALID_WEBHOOK');
  const headers={'paypal-auth-algo':'SHA256withRSA','paypal-cert-url':'https://api.sandbox.paypal.com/v1/notifications/certs/QA','paypal-transmission-id':'QA','paypal-transmission-sig':'QA','paypal-transmission-time':new Date().toISOString()};
  await assert.rejects(verifyPaypalWebhook(new Request('http://localhost',{headers}),{id:'QA'},{request:async()=>({verification_status:'FAILURE'})}),error=>error.code==='INVALID_WEBHOOK');
  await verifyPaypalWebhook(new Request('http://localhost',{headers}),{id:'QA'},{request:async()=>({verification_status:'SUCCESS'})});
  const raw=' {\n  "resource": {"id":"CAPTURE"}, "id" : "QA"\n}\n';
  await verifyPaypalWebhook(new Request('http://localhost',{headers}),JSON.parse(raw),{requestRaw:async(path,method,body)=>{assert(body.includes('"webhook_event":'+raw+'}'));assert.deepEqual(JSON.parse(body).webhook_event,JSON.parse(raw));return {verification_status:'SUCCESS'};}},raw);
  headers['paypal-cert-url']='http://127.0.0.1/private';await assert.rejects(verifyPaypalWebhook(new Request('http://localhost',{headers}),{id:'QA'},{}),error=>error.code==='INVALID_WEBHOOK');
 }finally{if(before===undefined)delete process.env.PAYPAL_WEBHOOK_ID;else process.env.PAYPAL_WEBHOOK_ID=before;}
});
test('Wallet preserves expiry, purchases, idempotency, VIP identity, refunds, debt and exact PayPal credits',async()=>{
 assert(['127.0.0.1','localhost'].includes(new URL(process.env.DATABASE_URL).hostname));
 const db=new Pool({connectionString:process.env.DATABASE_URL}),client=await db.connect();
 async function person(verified=false){const id=randomUUID();await client.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'QA wallet\',$2,true,now(),now())',[id,id+'@example.test']);await client.query("INSERT INTO profiles(user_id,name,gem,published,birth_date) VALUES($1,'QA wallet','quartz',true,'1990-01-01')",[id]);await lockWallet(client,id);if(verified){const session=randomUUID();await client.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[id]);await client.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '1 year',now()+interval '1 year')",[session,id]);await client.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[id,session]);}return id;}
 const credit=(id,key,amount,source='purchased')=>creditWallet(client,id,{key,amount,source,description:'QA credit'}),summary=id=>walletSummary(client,id);
 try{
  await client.query('BEGIN');const user=await person(),admin=await person(),key=randomUUID();
  const renewedUser=await person();await credit(renewedUser,randomUUID(),100);
  const oldBenefit=await purchaseBenefit(client,renewedUser,'customization-30',randomUUID());
  await client.query("UPDATE wallet_purchases SET expires_at=now()-interval '1 day' WHERE id=$1",[oldBenefit.id]);
  await client.query("UPDATE wallet_entitlements SET expires_at=now()-interval '1 day' WHERE user_id=$1",[renewedUser]);
  const renewedBenefit=await purchaseBenefit(client,renewedUser,'customization-30',randomUUID());
  await refundBenefit(client,oldBenefit.id,admin,'QA refund of an older purchase');
  assert.equal((await client.query("SELECT wallet_has_benefit($1,'customization') AS active",[renewedUser])).rows[0].active,true,'Refunding an old purchase must preserve its newer replacement.');
  await refundBenefit(client,renewedBenefit.id,admin,'QA refund of the current purchase');
  assert.equal((await client.query("SELECT wallet_has_benefit($1,'customization') AS active",[renewedUser])).rows[0].active,false,'Refunding the current purchase must revoke its entitlement.');
  assert.equal(await credit(user,key,100),true);assert.equal(await credit(user,key,100),false);await credit(user,randomUUID(),30,'promotional');assert.equal((await summary(user)).total,130);
  const buyKey=randomUUID(),purchase=await purchaseBenefit(client,user,'customization-30',buyKey);assert.equal((await summary(user)).promotional,10);assert.equal((await summary(user)).purchased,100);
  assert.equal((await purchaseBenefit(client,user,'customization-30',buyKey)).id,purchase.id);await assert.rejects(purchaseBenefit(client,user,'special-like',buyKey),error=>error.code==='REQUEST_CONFLICT');await assert.rejects(purchaseBenefit(client,user,'featured-30m',randomUUID()),error=>error.code==='PROFILE_NOT_ELIGIBLE');
  await client.query("UPDATE wallet_lots SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND source='promotional'",[user]);await settleExpiry(client,user);assert.equal((await summary(user)).total,100);assert.equal((await refundBenefit(client,purchase.id,admin,'QA expired promotional return')).restored,0);assert.equal((await summary(user)).total,100,'Refunds cannot renew expired promotions.');
  await assert.rejects(purchaseBenefit(client,user,'vip-30',randomUUID()),error=>error.code==='IDENTITY_REQUIRED');
  await purchaseBenefit(client,user,'filters-7',randomUUID());assert.equal((await summary(user)).purchased,60);await assert.rejects(purchaseBenefit(client,user,'plus-30',randomUUID()),error=>error.code==='ALREADY_INCLUDED');
  await assert.rejects(purchaseBenefit(client,user,'special-likes-5',randomUUID()).then(()=>purchaseBenefit(client,user,'special-likes-5',randomUUID())),error=>error.code==='INSUFFICIENT_FUNDS');assert.equal((await summary(user)).purchased,20);
  const verified=await person(true);await credit(verified,randomUUID(),3000);await awardMilestones(client,verified);await awardMilestones(client,verified);assert.equal((await summary(verified)).promotional,20,'First identity is rewarded once.');
  const beforeUnavailable=(await summary(verified)).total;await assert.rejects(purchaseBenefit(client,verified,'vip-plus-30',randomUUID()),error=>error.code==='PROFILE_NOT_ELIGIBLE');assert.equal((await summary(verified)).total,beforeUnavailable,'A VIP benefit that cannot deliver visibility must not debit the wallet.');
  const asset=randomUUID(),session=(await client.query('SELECT session_id FROM identity_verifications WHERE user_id=$1',[verified])).rows[0].session_id;
  await client.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,review_state,review_session_id,participants_declared,participant_count,approved_participants_revision) VALUES($1,$2,$3,'image/webp',100,'ready','approved',$4,true,0,0)",[asset,verified,'qa-wallet-'+asset,session]);await client.query('UPDATE profiles SET avatar_id=$2 WHERE user_id=$1',[verified,asset]);
  await purchaseBenefit(client,verified,'vip-plus-30',randomUUID());assert.equal((await client.query('SELECT wallet_vip($1)->>\'level\' AS level',[verified])).rows[0].level,'vip-plus');assert.equal((await client.query('SELECT vip_progress($1)->>\'level\' AS level',[verified])).rows[0].level,'none','Buying does not fabricate trajectory.');
  await client.query("UPDATE identity_verifications SET valid_until=now()-interval '1 second' WHERE user_id=$1",[verified]);assert.equal((await client.query('SELECT wallet_vip($1)->>\'level\' AS level',[verified])).rows[0].level,'none');
  const payer=await person(),orderId=randomUUID();await client.query("INSERT INTO centenario_orders(id,user_id,request_key,package_id,centenarios,amount_minor,currency,create_request_id,capture_request_id,paypal_order_id,state) VALUES($1,$2,$3,'centenarios-100',100,5000,'MXN',$4,$5,'QAPAYMENT100','created')",[orderId,payer,randomUUID(),randomUUID(),randomUUID()]);
  const remote={id:'QAPAYMENT100',status:'COMPLETED',purchase_units:[{custom_id:orderId,reference_id:orderId,payments:{captures:[{id:'QACAPTURE100',status:'COMPLETED',amount:{currency_code:'MXN',value:'50.00'}}]}}]},gateway={request:async()=>remote};
  remote.purchase_units[0].payments.captures[0].status='PENDING';assert.equal((await reconcileOrder(client,orderId,{gateway})).credited,false);assert.equal((await summary(payer)).purchased,0,'Pending captures must not credit the wallet.');
  remote.purchase_units[0].payments.captures[0].status='COMPLETED';assert.equal((await reconcileOrder(client,orderId,{gateway})).credited,true);await reconcileOrder(client,orderId,{gateway});assert.equal((await summary(payer)).purchased,100);
  const paidBenefit=await purchaseBenefit(client,payer,'special-likes-5',randomUUID());await applyOrderReversal(client,orderId,100,'QA full reversal after spending');assert.equal((await summary(payer)).debt,40);assert.equal((await summary(payer)).purchased,0);await applyOrderReversal(client,orderId,100,'QA duplicate reversal');assert.equal((await summary(payer)).debt,40);
  await credit(payer,randomUUID(),100);assert.equal((await summary(payer)).debt,0);assert.equal((await summary(payer)).purchased,60);await refundBenefit(client,paidBenefit.id,admin,'QA refund after debt paid');assert.equal((await summary(payer)).purchased,100,'A benefit refund must remain valid after a provider reversal and debt repayment.');
  const refundGateway={request:async()=>({id:'QAREFUND100',status:'COMPLETED',amount:{currency_code:'MXN',value:'50.00'},links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/WRONGCAPTURE'}]})};await assert.rejects(syncRefund(client,orderId,'QAREFUND100',{gateway:refundGateway}),error=>error.code==='REFUND_MISMATCH');
  await client.query('UPDATE wallets SET frozen=true WHERE user_id=$1',[payer]);await assert.rejects(purchaseBenefit(client,payer,'special-like',randomUUID()),error=>error.code==='WALLET_BLOCKED');
  const newUser=await person();await assert.rejects(claimReferral(client,newUser,(await summary(newUser)).referralCode),error=>error.code==='REFERRAL_UNAVAILABLE');
  assert.equal((await client.query('SELECT COALESCE(sum(amount),0)::int AS n FROM wallet_movements WHERE user_id=$1',[payer])).rows[0].n,(await summary(payer)).total-(await summary(payer)).debt,'Ledger and available balances stay consistent.');
  const disputedUser=await person(),disputedOrder=randomUUID();await client.query("INSERT INTO centenario_orders(id,user_id,request_key,package_id,centenarios,amount_minor,currency,create_request_id,capture_request_id,paypal_order_id,state) VALUES($1,$2,$3,'centenarios-100',100,5000,'MXN',$4,$5,'QADISPUTEORDER','created')",[disputedOrder,disputedUser,randomUUID(),randomUUID(),randomUUID()]);
  const lateUser=await person(),lateOrder=randomUUID();
  await client.query("INSERT INTO centenario_orders(id,user_id,request_key,package_id,centenarios,amount_minor,currency,create_request_id,capture_request_id,paypal_order_id,state) VALUES($1,$2,$3,'centenarios-100',100,5000,'MXN',$4,$5,'QALATEORDER','created')",[lateOrder,lateUser,randomUUID(),randomUUID(),randomUUID()]);
  const lateRemote={id:'QALATEORDER',status:'COMPLETED',purchase_units:[{custom_id:lateOrder,reference_id:lateOrder,payments:{captures:[{id:'QALATECAPTURE',status:'PARTIALLY_REFUNDED',amount:{currency_code:'MXN',value:'50.00'}}],refunds:[{id:'QALATEREFUND'}]}}]};
  const lateGateway={request:async path=>path.startsWith('/v2/payments/refunds/')?{id:'QALATEREFUND',status:'COMPLETED',amount:{currency_code:'MXN',value:'10.00'},links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/QALATECAPTURE'}]}:lateRemote};
  const lateResult=await reconcileOrder(client,lateOrder,{gateway:lateGateway});
  assert.equal((await summary(lateUser)).purchased,80,'A partial refund received before reconciliation credits only the remaining net amount.');
  assert.equal(lateResult.credited,true,'The response must reflect the credit created during reconciliation.');
  assert.equal(lateResult.state,'completed','A captured and partially refunded order must leave the created state.');
  const latePersisted=(await client.query('SELECT state,credited_at FROM centenario_orders WHERE id=$1',[lateOrder])).rows[0];assert.equal(latePersisted.state,lateResult.state);assert(latePersisted.credited_at);
  await reconcileOrder(client,lateOrder,{gateway:lateGateway});assert.equal((await summary(lateUser)).purchased,80,'Repeating the partial-refund reconciliation cannot credit or deduct twice.');
  lateRemote.purchase_units[0].payments.captures[0].status='REFUNDED';
  lateRemote.purchase_units[0].payments.refunds.push({id:'QALATEREFUNDREST'});
  const fullLateGateway={request:async path=>path.endsWith('/QALATEREFUNDREST')?{id:'QALATEREFUNDREST',status:'COMPLETED',amount:{currency_code:'MXN',value:'40.00'},links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/QALATECAPTURE'}]}:lateGateway.request(path)};
  const fullLate=await reconcileOrder(client,lateOrder,{gateway:fullLateGateway});assert.equal(fullLate.state,'refunded');assert.equal(fullLate.credited,true);assert.equal((await summary(lateUser)).total,0);
  await reconcileOrder(client,lateOrder,{gateway:fullLateGateway});assert.equal((await summary(lateUser)).debt,0,'A repeated completed refund must not create extra debt.');
  const disputedRemote={id:'QADISPUTEORDER',status:'COMPLETED',purchase_units:[{custom_id:disputedOrder,reference_id:disputedOrder,payments:{captures:[{id:'QADISPUTECAPTURE',status:'COMPLETED',amount:{currency_code:'MXN',value:'50.00'}}]}}]};
  const dispute={dispute_id:'QA-DISPUTE',status:'WAITING_FOR_BUYER_RESPONSE',disputed_transactions:[{seller_transaction_id:'QADISPUTECAPTURE'}]};
  const disputeGateway={request:async path=>path.startsWith('/v1/customer/disputes/')?dispute:path.startsWith('/v2/payments/refunds/')?{id:'QADISPUTEREFUND',status:'COMPLETED',amount:{currency_code:'MXN',value:'50.00'},links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/QADISPUTECAPTURE'}]}:disputedRemote};
  await reconcileOrder(client,disputedOrder,{gateway:disputeGateway});await syncDispute(client,'QA-DISPUTE',{gateway:disputeGateway});assert.equal((await summary(disputedUser)).frozen,true);
  dispute.status='RESOLVED';dispute.dispute_outcome={outcome_code:'RESOLVED_BUYER_FAVOUR'};await syncDispute(client,'QA-DISPUTE',{gateway:disputeGateway});assert.equal((await summary(disputedUser)).frozen,true,'Buyer resolution cannot unfreeze funds before the refund is confirmed.');
  disputedRemote.purchase_units[0].payments.captures[0].status='REFUNDED';disputedRemote.purchase_units[0].payments.refunds=[{id:'QADISPUTEREFUND'}];await syncDispute(client,'QA-DISPUTE',{gateway:disputeGateway});assert.equal((await summary(disputedUser)).frozen,false);assert.equal((await summary(disputedUser)).total,0);
 }finally{await client.query('ROLLBACK');client.release();await db.end();}
});
