import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdir} from 'node:fs/promises';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {localStage2Server} from './local-stage2-server.mjs';
import {commerceMaintenance} from '../shared/centenario-maintenance.mjs';
import {processRewards} from '../shared/centenario-rewards.mjs';
import {PayPalSandboxClient} from '../shared/paypal-sandbox.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
assert(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname));
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],tag=randomUUID().slice(0,8),password='Stage3-'+randomUUID()+'!',hash=await hashPassword(password),orders=new Map(),refunds=new Map(),disputes=new Map(),requests=new Map();let created=0,captured=0,refunded=0,qa,browser;
const provider=createServer(async(req,res)=>{
 let raw='';for await(const chunk of req)raw+=chunk;res.setHeader('content-type','application/json');const respond=(body,status=200)=>{res.statusCode=status;res.end(JSON.stringify(body));};
 if(req.url==='/v1/oauth2/token'){assert.equal(req.headers.authorization,'Basic '+Buffer.from('qa-client:qa-secret').toString('base64'));return respond({access_token:'qa-token'});}
 assert.equal(req.headers.authorization,'Bearer qa-token');
 if(req.url.startsWith('/v1/customer/disputes/'))return respond(disputes.get(req.url.split('/').at(-1))??{},disputes.has(req.url.split('/').at(-1))?200:404);
 if(req.url==='/v1/notifications/verify-webhook-signature')return respond({verification_status:JSON.parse(raw).transmission_sig==='qa-valid'?'SUCCESS':'FAILURE'});
 const input=raw?JSON.parse(raw):{};
 if(req.method==='POST'&&requests.has(req.headers['paypal-request-id']))return respond(requests.get(req.headers['paypal-request-id']));
 if(req.method==='POST'&&req.url==='/v2/checkout/orders'){
  const id='QAORDER'+tag+(++created),order={id,status:'APPROVED',purchase_units:input.purchase_units};orders.set(id,order);requests.set(req.headers['paypal-request-id'],order);return respond(order,201);
 }
 if(req.url.startsWith('/v2/checkout/orders/')){
  const order=orders.get(req.url.split('/')[4]);if(!order)return respond({},404);
  if(req.url.endsWith('/capture')){captured++;order.status='COMPLETED';order.purchase_units[0].payments={captures:[{id:'QACAPTURE'+tag+captured,status:'COMPLETED',amount:order.purchase_units[0].amount}]};requests.set(req.headers['paypal-request-id'],structuredClone(order));}return respond(order);
 }
 if(req.url.startsWith('/v2/payments/captures/')){
  const id=req.url.split('/')[4],order=[...orders.values()].find(order=>order.purchase_units[0].payments?.captures[0].id===id);if(!order)return respond({},404);
  const capture=order.purchase_units[0].payments.captures[0];
  if(req.method==='GET')return respond({...capture,supplementary_data:{related_ids:{order_id:order.id}}});
  const refund={id:'QAREFUND'+tag+(++refunded),status:'COMPLETED',amount:input.amount,links:[{rel:'up',href:'https://api-m.sandbox.paypal.com/v2/payments/captures/'+id}]};refunds.set(refund.id,refund);capture.status='REFUNDED';order.purchase_units[0].payments.refunds=[refund];requests.set(req.headers['paypal-request-id'],refund);return respond(refund,201);
 }
 if(req.url.startsWith('/v2/payments/refunds/'))return respond(refunds.get(req.url.split('/')[4])??{});
 respond({},404);
});
await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));
async function person(name,{role=null,verified=false,complete=false,days=1}={}){
 const id=randomUUID(),email=id+'@example.test';ids.push(id);await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now()-make_interval(days=>$4),now())',[id,'QA Stage3 '+name+' '+tag,email,days]);
 await db.query("INSERT INTO profiles(user_id,name,gem,published,birth_date,bio,location,gender,interests) VALUES($1,$2,'quartz',true,'1990-01-01',$3,'QA City','Mujer',ARRAY['cine'])",[id,'QA Stage3 '+name+' '+tag,complete?'QA perfil completo respetuoso de prueba':'']);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);if(role)await db.query('INSERT INTO staff_roles(user_id,role) VALUES($1,$2)',[id,role]);
 if(verified){const session=randomUUID();await db.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[id]);await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '1 year',now()+interval '1 year')",[session,id]);await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[id,session]);
  if(complete){const asset=randomUUID();await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,review_state,review_session_id,participants_declared,participant_count,approved_participants_revision) VALUES($1,$2,$3,'image/webp',100,'ready','approved',$4,true,0,0)",[asset,id,'qa-stage3-'+asset,session]);await db.query('UPDATE profiles SET avatar_id=$2 WHERE user_id=$1',[id,asset]);}
 }
 return {id,email};
}
const post=(context,data)=>context.request.post(qa.origin+'/api/v1/wallet',{headers:{Origin:qa.origin},data});
async function get(context){const response=await context.request.get(qa.origin+'/api/v1/wallet');assert.equal(response.status(),200,await response.text());return response.json();}
const admin=(context,data)=>context.request.post(qa.origin+'/api/v1/admin/commerce',{headers:{Origin:qa.origin},data});
async function login(user,width=1440){const context=await browser.newContext({viewport:{width,height:1000}});let response;for(let attempt=0;attempt<6;attempt++){response=await context.request.post(qa.origin+'/api/auth/sign-in/email',{headers:{Origin:qa.origin},data:{email:user.email,password}});if(response.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(response.status(),200);await context.request.post(qa.origin+'/api/v1/adult-consent',{headers:{Origin:qa.origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}});return context;}
async function topup(context,packageId='centenarios-100'){const response=await post(context,{action:'create',packageId,requestKey:randomUUID()});assert.equal(response.status(),200,await response.text());const orderId=(await response.json()).orderId;const capture=await post(context,{action:'capture',orderId});assert.equal(capture.status(),200,await capture.text());assert.equal((await capture.json()).credited,true);return orderId;}
try{
 qa=await localStage2Server({QA_PAYPAL_ORIGIN:`http://127.0.0.1:${provider.address().port}`,PAYPAL_ENVIRONMENT:'sandbox',PAYPAL_CLIENT_ID:'qa-client',PAYPAL_CLIENT_SECRET:'qa-secret',PAYPAL_WEBHOOK_ID:'QA-WEBHOOK',IDENTITY_ENCRYPTION_KEY:randomBytes(32).toString('base64'),SMTP_HOST:'127.0.0.1',SMTP_PORT:'1025',SMTP_USER:'',SMTP_PASSWORD:''});browser=await chromium.launch({channel:'msedge',headless:true});
 const a=await person('A',{verified:true}),b=await person('B'),target=await person('Target',{verified:true}),staffUser=await person('Admin',{role:'admin'}),moderator=await person('Moderator',{role:'moderator'});
 const ac=await login(a),bc=await login(b,390),tc=await login(target),staff=await login(staffUser),mc=await login(moderator),guest=await browser.newContext();
 assert.equal((await guest.request.get(qa.origin+'/api/v1/wallet')).status(),401);assert.equal((await mc.request.get(qa.origin+'/api/v1/admin/commerce')).status(),403);
 assert.equal((await ac.request.get(qa.origin+'/api/v1/profiles?gems=quartz,ruby')).status(),403);
 const customUser=await person('Custom',{verified:true,complete:true}),cc=await login(customUser),customBefore=(await get(cc)).wallet.total;
 for(const amount of [39,100001,-1,40.5,'40',null]){const rejected=await post(cc,{action:'create',packageId:'custom',centenarios:amount,requestKey:randomUUID()});assert(rejected.status()>=400&&rejected.status()<500,'Invalid custom quantities must be rejected.');}
 const customKey=randomUUID(),customPayload={action:'create',packageId:'custom',centenarios:40,amountMinor:1,requestKey:customKey},minimum=await post(cc,customPayload);assert.equal(minimum.status(),200);const minimumId=(await minimum.json()).orderId;
 assert.equal(orders.get(minimumId).purchase_units[0].amount.value,'20.00','The server must ignore client-supplied prices.');
 assert.equal((await (await post(cc,customPayload)).json()).orderId,minimumId);
 assert.equal((await post(cc,{...customPayload,centenarios:41})).status(),409,'Changing custom quantity requires a fresh request key.');
 for(let repeat=0;repeat<2;repeat++)assert.equal((await post(cc,{action:'capture',orderId:minimumId})).status(),200);
 assert.equal((await get(cc)).wallet.total,customBefore+40,'Repeated captures must not credit twice.');
 const maximum=await post(cc,{action:'create',packageId:'custom',centenarios:100000,requestKey:randomUUID()});assert.equal(maximum.status(),200);const maximumId=(await maximum.json()).orderId;
 assert.equal(orders.get(maximumId).purchase_units[0].amount.value,'50000.00');assert.equal((await post(cc,{action:'capture',orderId:maximumId})).status(),200);
 assert.equal((await get(cc)).wallet.total,customBefore+100040);
 assert.equal((await post(cc,{action:'purchase',productId:'plus-30',requestKey:randomUUID()})).status(),200);assert.equal((await cc.request.get(qa.origin+'/api/v1/profiles?gems=quartz,ruby&verified=1&interest=cine')).status(),200,'Plus must actually enable paid discovery filters.');
 assert.equal((await get(cc)).wallet.total,customBefore+100040-180);
 assert.equal((await post(cc,{action:'purchase',productId:'filters-7',requestKey:randomUUID()})).status(),409,'Plus cannot be charged again as a filter pass.');
 const before=(await get(ac)).wallet.total,key=randomUUID(),createdResponse=await post(ac,{action:'create',packageId:'centenarios-100',requestKey:key});assert.equal(createdResponse.status(),200);const orderId=(await createdResponse.json()).orderId;
 assert.equal((await (await post(ac,{action:'create',packageId:'centenarios-100',requestKey:key})).json()).orderId,orderId);assert.equal((await post(ac,{action:'create',packageId:'centenarios-200',requestKey:key})).status(),409);assert.equal((await post(bc,{action:'capture',orderId})).status(),404);
 const capturesBefore=captured,captures=await Promise.all([post(ac,{action:'capture',orderId}),post(ac,{action:'capture',orderId})]);for(const response of captures)assert.equal(response.status(),200,await response.text());assert.equal((await get(ac)).wallet.total,before+100);assert.equal(captured,capturesBefore+1);
 const buyKey=randomUUID(),buyPayload={action:'purchase',productId:'special-like',requestKey:buyKey},purchases=await Promise.all([post(ac,buyPayload),post(ac,buyPayload)]);for(const response of purchases)assert.equal(response.status(),200,await response.text());assert.equal((await get(ac)).wallet.total,before+90);assert.equal((await get(ac)).wallet.specialLikes,1);
 for(const [blocker,blocked] of [[a.id,target.id],[target.id,a.id]]){
  await db.query('INSERT INTO user_blocks(user_id,target_id) VALUES($1,$2)',[blocker,blocked]);
  assert.equal((await post(ac,{action:'special-like',targetId:target.id,requestKey:randomUUID()})).status(),404);
  assert.equal((await get(ac)).wallet.specialLikes,1,'A block in either direction must not consume a purchased like.');
  await db.query('DELETE FROM user_blocks WHERE user_id=$1 AND target_id=$2',[blocker,blocked]);
 }
 await db.query('UPDATE profiles SET published=false WHERE user_id=$1',[target.id]);
 assert.equal((await post(ac,{action:'special-like',targetId:target.id,requestKey:randomUUID()})).status(),404);
 await db.query('UPDATE profiles SET published=true,suspended_at=now() WHERE user_id=$1',[target.id]);
 assert.equal((await post(ac,{action:'special-like',targetId:target.id,requestKey:randomUUID()})).status(),404);
 assert.equal((await get(ac)).wallet.specialLikes,1,'Hidden and suspended targets must not consume a purchased like.');
 await db.query('UPDATE profiles SET suspended_at=NULL WHERE user_id=$1',[target.id]);
 await db.query("INSERT INTO profile_interests(user_id,target_id,kind) VALUES($1,$2,'like')",[target.id,a.id]);const special={action:'special-like',targetId:target.id,requestKey:randomUUID()};assert.equal((await (await post(ac,special)).json()).match,true);assert.equal((await post(ac,special)).status(),200);assert.equal((await get(ac)).wallet.specialLikes,0);assert.equal((await post(ac,{...special,requestKey:randomUUID()})).status(),409);
 assert((await get(tc)).incomingLikes.some(item=>item.id===a.id));
 await db.query('INSERT INTO user_blocks(user_id,target_id) VALUES($1,$2)',[target.id,a.id]);
 assert(!(await get(tc)).incomingLikes.some(item=>item.id===a.id),'Blocked senders must disappear from incoming special likes.');
 await db.query('DELETE FROM user_blocks WHERE user_id=$1 AND target_id=$2',[target.id,a.id]);
 assert.equal((await post(bc,{action:'purchase',productId:'vip-30',requestKey:randomUUID()})).status(),403);assert.equal((await post(ac,{action:'purchase',productId:'featured-30m',requestKey:randomUUID()})).status(),403);
 const filter=(await (await post(ac,{action:'purchase',productId:'filters-7',requestKey:randomUUID()})).json()).purchase;assert(filter.id);assert.equal((await ac.request.get(qa.origin+'/api/v1/profiles?gems=quartz,ruby&verified=1&interest=cine')).status(),200);
 assert.equal((await post(ac,{action:'purchase',productId:'filters-7',requestKey:randomUUID()})).status(),409);assert.equal((await admin(staff,{action:'refund-benefit',id:filter.id,reason:'QA reintegro de pase de filtros'})).status(),200);assert.equal((await ac.request.get(qa.origin+'/api/v1/profiles?verified=1')).status(),403);
 const bOrder=await topup(bc),bRow=(await db.query('SELECT id FROM centenario_orders WHERE paypal_order_id=$1',[bOrder])).rows[0];await post(bc,{action:'purchase',productId:'special-likes-5',requestKey:randomUUID()});const refundKey=randomUUID();
 assert.equal((await admin(staff,{action:'refund-payment',id:bRow.id,requestKey:refundKey,reason:'QA devolución de pago sandbox'})).status(),200);assert.equal((await get(bc)).wallet.debt,40);assert.equal((await post(bc,{action:'purchase',productId:'special-like',requestKey:randomUUID()})).status(),409);assert.equal((await admin(staff,{action:'refund-payment',id:bRow.id,requestKey:refundKey,reason:'QA devolución repetida segura'})).status(),200);assert.equal((await get(bc)).wallet.debt,40);
 await topup(bc);assert.equal((await get(bc)).wallet.debt,0);assert.equal((await get(bc)).wallet.total,60);
 const webhookOrder=(await (await post(bc,{action:'create',packageId:'centenarios-100',requestKey:randomUUID()})).json()).orderId,event={id:'WH-QA-'+randomUUID(),event_type:'CHECKOUT.ORDER.APPROVED',resource:{id:webhookOrder}},headers={'paypal-auth-algo':'SHA256withRSA','paypal-cert-url':'https://api.sandbox.paypal.com/v1/notifications/certs/QA','paypal-transmission-id':randomUUID(),'paypal-transmission-time':new Date().toISOString(),'paypal-transmission-sig':'qa-invalid'};
 assert.equal((await guest.request.post(qa.origin+'/api/webhooks/paypal',{headers,data:event})).status(),400);assert.equal((await get(bc)).wallet.total,60);headers['paypal-transmission-sig']='qa-valid';assert.equal((await guest.request.post(qa.origin+'/api/webhooks/paypal',{headers,data:event})).status(),200);assert.equal((await guest.request.post(qa.origin+'/api/webhooks/paypal',{headers,data:event})).status(),200);assert.equal((await get(bc)).wallet.total,160);assert.equal((await db.query('SELECT count(*)::int AS n FROM centenario_webhooks WHERE event_id=$1',[event.id])).rows[0].n,1);
 const recoveryOrder=(await (await post(bc,{action:'create',packageId:'centenarios-100',requestKey:randomUUID()})).json()).orderId;
 const localGateway=new PayPalSandboxClient({env:{PAYPAL_ENVIRONMENT:'sandbox',PAYPAL_CLIENT_ID:'qa-client',PAYPAL_CLIENT_SECRET:'qa-secret'},fetcher:(url,options)=>fetch(url.replace('https://api-m.sandbox.paypal.com',`http://127.0.0.1:${provider.address().port}`),options)});
 await commerceMaintenance(db,{gateway:localGateway,userIds:ids});assert.equal((await get(bc)).wallet.total,260,'Background reconciliation must recover a missing browser callback.');await commerceMaintenance(db,{gateway:localGateway,userIds:ids});assert.equal((await get(bc)).wallet.total,260);assert.equal((await db.query('SELECT state FROM centenario_orders WHERE paypal_order_id=$1',[recoveryOrder])).rows[0].state,'completed');
 const disputeId='QA-DISPUTE-'+tag,recoveryRow=(await db.query('SELECT id,capture_id FROM centenario_orders WHERE paypal_order_id=$1',[recoveryOrder])).rows[0];
 disputes.set(disputeId,{dispute_id:disputeId,status:'WAITING_FOR_BUYER_RESPONSE',disputed_transactions:[{seller_transaction_id:recoveryRow.capture_id}]});
 await db.query("INSERT INTO centenario_disputes(dispute_id,order_id,status) VALUES($1,$2,'WAITING_FOR_BUYER_RESPONSE')",[disputeId,recoveryRow.id]);
 assert.equal((await get(bc)).wallet.frozen,true);assert.equal((await admin(staff,{action:'review-dispute',disputeId,release:true,reason:'QA cannot lift an open dispute'})).status(),409);assert.equal((await get(bc)).wallet.frozen,true);
 disputes.get(disputeId).status='RESOLVED';disputes.get(disputeId).dispute_outcome={outcome_code:'RESOLVED_SELLER_FAVOUR'};
 assert.equal((await admin(staff,{action:'review-dispute',disputeId,release:true,reason:'QA confirmed closed dispute settlement'})).status(),200);assert.equal((await get(bc)).wallet.frozen,false);assert.equal((await get(bc)).wallet.total,260);
 const invite=await person('Inviter',{verified:true,complete:true,days:3}),invitee=await person('Invitee',{verified:false,days:0}),ic=await login(invite),iec=await login(invitee);const inviteCode=(await get(ic)).wallet.referralCode;
 assert.equal((await post(iec,{action:'referral',code:inviteCode})).status(),200);assert.equal((await post(iec,{action:'referral',code:inviteCode})).status(),200);
 const verifiedTemplate=await db.query('SELECT * FROM identity_verifications WHERE user_id=$1',[invite.id]);assert(verifiedTemplate.rowCount); // Actual review fixtures follow below.
 const session=randomUUID(),asset=randomUUID();await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '1 year',now()+interval '1 year')",[session,invitee.id]);await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[invitee.id,session]);await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,review_state,review_session_id,participants_declared,participant_count,approved_participants_revision) VALUES($1,$2,$3,'image/webp',100,'ready','approved',$4,true,0,0)",[asset,invitee.id,'qa-stage3-'+asset,session]);await db.query("UPDATE profiles SET bio='QA perfil completo de invitacion',avatar_id=$2 WHERE user_id=$1",[invitee.id,asset]);
 await processRewards(db,50,ids);await processRewards(db,50,ids);assert.equal((await get(ic)).wallet.promotional,50);assert.equal((await get(iec)).wallet.promotional,50);assert.equal((await db.query('SELECT count(*)::int AS n FROM wallet_movements WHERE user_id=$1 AND kind=\'reward\'',[invitee.id])).rows[0].n,3);
 for(let index=0;index<6;index++){const extra=await person('Referral '+index,{verified:true,complete:true,days:0});await db.query('INSERT INTO wallet_referrals(invitee_id,referrer_id) VALUES($1,$2)',[extra.id,invite.id]);}
 await processRewards(db,50,ids);await processRewards(db,50,ids);assert.equal((await get(ic)).wallet.promotional,130,'At most five invitations can reward a referrer in a month.');
 await db.query('DELETE FROM wallet_referrals WHERE invitee_id=$1',[invitee.id]);await processRewards(db,50,ids);assert.equal((await get(ic)).wallet.promotional,130,'Deleting an invitation cannot reset the monthly quota.');
 await db.query("INSERT INTO wallet_entitlements(user_id,benefit,expires_at) VALUES($1,'filters',now()-interval '1 day') ON CONFLICT(user_id,benefit) DO UPDATE SET expires_at=EXCLUDED.expires_at,expiry_notified_at=NULL",[target.id]);
 await commerceMaintenance(db,{gateway:localGateway,userIds:ids});await commerceMaintenance(db,{gateway:localGateway,userIds:ids});assert.equal((await db.query("SELECT count(*)::int AS n FROM account_notifications WHERE user_id=$1 AND event_key LIKE 'benefit-ended:%'",[target.id])).rows[0].n,1,'Benefit expiry sends a single notice.');
 await db.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING',[target.id]);await admin(staff,{action:'freeze',userId:target.id,reason:'QA revisión manual de cartera'});assert.equal((await get(tc)).wallet.frozen,true);assert.equal((await post(tc,{action:'create',packageId:'centenarios-100',requestKey:randomUUID()})).status(),409);await admin(staff,{action:'unfreeze',userId:target.id,reason:'QA revisión de cartera completada'});assert.equal((await get(tc)).wallet.frozen,false);
 await ac.route('https://www.sandbox.paypal.com/web-sdk/v6/core',route=>route.fulfill({contentType:'application/javascript',body:`window.paypal={createInstance:async()=>({findEligibleMethods:async()=>({isEligible:()=>true}),createCardFieldsOneTimePaymentSession:()=>({createCardFieldsComponent:({placeholder})=>{const frame=document.createElement('iframe');frame.title=placeholder;return frame;},submit:async orderId=>({state:'succeeded',data:{orderId}})}),createPayPalOneTimePaymentSession:()=>({start:async()=>{}})})};`}));
 const page=await ac.newPage();await page.goto(qa.origin+'/?wallet=return');const panel=page.locator('.centenario-wallet');await panel.getByRole('heading',{name:'Mis centenarios',exact:true}).waitFor();await panel.getByRole('button',{name:'Recargar saldo de prueba',exact:true}).click();const checkout=panel.locator('.paypal-sandbox-test');await checkout.getByLabel('Código postal de facturación').fill('01000');await checkout.getByRole('button',{name:'Pagar con tarjeta de prueba'}).click();await checkout.getByText('Pago sandbox confirmado. Los centenarios de prueba ya están en su cartera.',{exact:true}).waitFor();
 await panel.getByRole('button',{name:'Elegir Personalización',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByRole('button',{name:'Confirmar compra',exact:true}).click();await panel.getByRole('combobox',{name:'Color de su perfil',exact:true}).waitFor();assert.equal(await panel.getByRole('combobox',{name:'Color de su perfil',exact:true}).inputValue(),'');await panel.getByRole('combobox',{name:'Color de su perfil',exact:true}).selectOption('rose');await panel.getByText('Color guardado.',{exact:true}).waitFor();assert.equal((await get(ac)).wallet.customization,'rose');await panel.getByRole('combobox',{name:'Color de su perfil',exact:true}).selectOption('gold');await panel.getByText('Color guardado.',{exact:true}).waitFor();assert.equal((await get(ac)).wallet.customization,'gold');assert.equal((await (await guest.request.get(qa.origin+'/api/v1/profiles/'+a.id)).json()).customizationTheme,'gold');
 await panel.getByRole('button',{name:'Ver mi perfil',exact:true}).click();
 const coloredProfile=page.locator('.social-dialog.commerce-theme-gold');await coloredProfile.waitFor();
 assert.equal(await coloredProfile.locator('.social-cover').evaluate(node=>getComputedStyle(node).borderBottomColor),'rgb(223, 188, 121)');
 assert.match(await coloredProfile.locator('.social-avatar').evaluate(node=>getComputedStyle(node).boxShadow),/223, 188, 121/);
 await page.setViewportSize({width:390,height:900});
 assert.equal(await coloredProfile.locator('.social-cover').evaluate(node=>getComputedStyle(node).borderBottomWidth),'3px');
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:900});await mkdir('.data/qa/stage3',{recursive:true});await panel.screenshot({path:'.data/qa/stage3/wallet-mobile.png'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const adminPage=await staff.newPage();await adminPage.goto(qa.origin+'/admin?section=commerce');await adminPage.getByRole('region',{name:'Tabla de Carteras',exact:true}).waitFor();await adminPage.screenshot({path:'.data/qa/stage3/backoffice.png',fullPage:true});
 const expiryPage=await ac.newPage(),expirySnapshot=await get(ac);let firstExpiryResponse=true,expiryAt=0;
 await expiryPage.routeWebSocket('**/realtime',socket=>socket.close());
 await expiryPage.route('**/api/v1/wallet?*',async route=>{
  const value=structuredClone(expirySnapshot);
  if(firstExpiryResponse){firstExpiryResponse=false;expiryAt=Date.now()+1500;}
  const active=Date.now()<expiryAt;
  value.wallet.entitlements=value.wallet.entitlements.map(item=>item.benefit==='customization'?{...item,active,expiresAt:new Date(expiryAt).toISOString()}:item);
  value.wallet.nextExpiry=null;
  await route.fulfill({json:value});
 });
 await expiryPage.goto(qa.origin+'/?wallet=return');
 await expiryPage.getByRole('combobox',{name:'Color de su perfil',exact:true}).waitFor();
 await expiryPage.getByRole('combobox',{name:'Color de su perfil',exact:true}).waitFor({state:'detached',timeout:8000});
 await expiryPage.close();
 console.log('PASS stage 3: wallet balances, concurrent/duplicate credit and purchase, ownership, special likes/match, paid filters, benefit refund, PayPal refund/debt, signed/repeated webhooks, referrals and milestones, manual restrictions, checkout/card UI, customization and mobile/backoffice. Simulated provider only.');
}catch(error){console.error('Stage 3 failed:',error);throw error;}finally{
 try{if(browser)await browser.close();}finally{try{if(ids.length){await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[]) OR target_id=ANY($1::text[])',[ids]);await db.query('UPDATE profiles SET avatar_id=NULL,cover_id=NULL,card_photo_id=NULL WHERE user_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM media_assets WHERE owner_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);}}finally{try{await db.end();}finally{try{if(qa)await qa.stop();}finally{await new Promise(resolve=>provider.close(resolve));}}}}
}
