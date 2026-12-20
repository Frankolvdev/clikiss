import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdir} from 'node:fs/promises';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {localStage2Server} from './local-stage2-server.mjs';
import {refreshTrajectory,notifyReleasedReviews} from '../shared/reputation.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
assert(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname),'Local DB only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],tag=randomUUID().slice(0,8),password='Stage2-'+randomUUID()+'!',hash=await hashPassword(password),providerOrders=new Map(),providerRequests=new Map();let creates=0,captures=0;
const provider=createServer(async(req,res)=>{
 let body='';for await(const chunk of req)body+=chunk;const input=body?Object.fromEntries(new URLSearchParams(body)):{};
 res.setHeader('content-type','application/json');const respond=(data,status=200)=>{res.statusCode=status;res.end(JSON.stringify(data));};
 if(req.url==='/v1/oauth2/token'){assert.equal(req.headers.authorization,'Basic '+Buffer.from('qa-client:qa-secret').toString('base64'));assert.equal(input.grant_type,'client_credentials');return respond({access_token:'qa-server-token'});}
 assert.equal(req.headers.authorization,'Bearer qa-server-token');
 if(req.method==='POST'&&req.url==='/v2/checkout/orders'){
  const key=req.headers['paypal-request-id'];assert(key);if(providerRequests.has(key))return respond(providerRequests.get(key));
  creates++;const data=JSON.parse(body),id='QAORDER'+tag+String(creates).padStart(8,'0'),order={id,status:'CREATED',purchase_units:data.purchase_units};providerOrders.set(id,order);providerRequests.set(key,order);return respond(order,201);
 }
 const id=req.url.split('/')[4],order=providerOrders.get(id);if(!order)return respond({error:'not-found'},404);
 if(req.method==='GET'){
  if(order.purchase_units[0].payments?.captures[0].status==='PENDING')order.purchase_units[0].payments.captures[0].status='COMPLETED';return respond(order);
 }
 if(req.url.endsWith('/capture')){
  if(order.status==='COMPLETED')return respond({details:[{issue:'ORDER_ALREADY_CAPTURED'}]},422);
  captures++;assert(req.headers['paypal-request-id']);order.status='COMPLETED';const unit=order.purchase_units[0],value=unit.amount.value;
  unit.payments={captures:[{id:'QACAPTURE'+tag+String(captures).padStart(8,'0'),status:value==='100.00'?'PENDING':value==='250.00'?'DECLINED':'COMPLETED',amount:{currency_code:'MXN',value:value==='500.00'?'499.99':value}}]};return respond(order,201);
 }
 respond({error:'unsupported'},404);
});
await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));
let qa,browser;
async function person(name,role,verified=true){const id=randomUUID(),email=id+'@example.test',submission=randomUUID();ids.push(id);await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now()-interval \'100 days\',now())',[id,`QA ${name} ${tag}`,email]);await db.query("INSERT INTO profiles(user_id,name,gem,birth_date,published) VALUES($1,$2,'tiger-eye','1990-01-01',true)",[id,`QA ${name} ${tag}`]);await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);if(role)await db.query('INSERT INTO staff_roles(user_id,role) VALUES($1,$2)',[id,role]);if(verified){await db.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[id]);await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '1 year',now()+interval '1 year')",[submission,id]);await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[id,submission]);}return {id,email,name:`QA ${name} ${tag}`};}
const post=(context,path,data)=>context.request.post(qa.origin+'/api/v1/'+path,{headers:{Origin:qa.origin},data});
const get=async(context,path)=>{const response=await context.request.get(qa.origin+'/api/v1/'+path);assert.equal(response.status(),200,await response.text());return response.json();};
async function login(user,width=1440){const context=await browser.newContext({viewport:{width,height:1050}});let response;for(let attempt=0;attempt<6;attempt++){response=await context.request.post(qa.origin+'/api/auth/sign-in/email',{headers:{Origin:qa.origin},data:{email:user.email,password}});if(response.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(response.status(),200,await response.text());assert.equal((await post(context,'adult-consent',{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'})).status(),200);return context;}
try{
 qa=await localStage2Server({QA_PAYPAL_ORIGIN:`http://127.0.0.1:${provider.address().port}`,PAYPAL_ENVIRONMENT:'sandbox',PAYPAL_CLIENT_ID:'qa-client',PAYPAL_CLIENT_SECRET:'qa-secret',IDENTITY_ENCRYPTION_KEY:randomBytes(32).toString('base64'),SMTP_HOST:'127.0.0.1',SMTP_PORT:'1025',SMTP_USER:'',SMTP_PASSWORD:''});
 browser=await chromium.launch({channel:'msedge',headless:true});await mkdir('.data/qa/stage2',{recursive:true});
 const a=await person('Encounter A'),b=await person('Encounter B'),c=await person('Unrelated',null,false),admin=await person('Reviewer','admin'),moderator=await person('Moderator','moderator'),support=await person('Support','support');
 const ac=await login(a),bc=await login(b,390),cc=await login(c),staff=await login(admin),mc=await login(moderator),sc=await login(support),guest=await browser.newContext();
 await db.query("INSERT INTO conversations(id,user_low,user_high,kind) VALUES($1,LEAST($2::text,$3::text),GREATEST($2::text,$3::text),'match')",[randomUUID(),a.id,b.id]);
 assert.equal((await post(guest,'encounters',{action:'request',id:randomUUID(),personId:b.id,nonCommercial:true})).status(),401);
 assert.equal((await post(ac,'encounters',{action:'request',id:randomUUID(),personId:a.id,nonCommercial:true})).status(),400);
 assert.equal((await post(ac,'social/me',{type:'invite',id:randomUUID(),recipientId:b.id})).status(),409);
 const ap=await ac.newPage(),bp=await bc.newPage();await ap.goto(qa.origin+'/?reputation=return');await bp.goto(qa.origin+'/?reputation=return');
 const ar=ap.locator('.reputation-panel'),br=bp.locator('.reputation-panel');await ar.getByRole('heading',{name:'Reseñas y VIP',exact:true}).waitFor();await ar.getByLabel('Persona de sus conversaciones').selectOption(b.id);await ar.getByRole('checkbox',{name:/Confirmo que tuvimos/}).check();await ar.getByRole('button',{name:'Solicitar confirmación mutua'}).click();await ar.getByText('Solicitud enviada. La otra persona debe confirmar por separado.',{exact:true}).waitFor();
 const pending=(await get(ac,'encounters')).items[0];assert.equal(pending.status,'pending');assert.equal((await get(cc,'encounters')).items.length,0);
 assert.equal((await post(ac,'encounters',{action:'confirm',id:pending.id,revision:0,nonCommercial:true})).status(),403);
 assert.equal((await post(cc,'encounters',{action:'confirm',id:pending.id,revision:0,nonCommercial:true})).status(),404);
 assert.equal((await post(bc,'encounters',{action:'confirm',id:pending.id,revision:1,nonCommercial:true})).status(),409);
 assert.equal((await post(bc,'encounters',{action:'confirm',id:pending.id,revision:0})).status(),400);
 await br.getByRole('button',{name:'Actualizar reseñas y trayectoria'}).click();const incoming=br.locator('.encounter-list article').filter({hasText:a.name});await incoming.getByRole('checkbox',{name:/Confirmo que tuvimos/}).check();await incoming.getByRole('button',{name:'Confirmar encuentro'}).click();await br.getByText('Confirmación guardada. Ambas personas pueden dejar su reseña.',{exact:true}).waitFor();
 await ar.getByRole('button',{name:'Actualizar reseñas y trayectoria'}).click();const own=ar.locator('.encounter-list article').filter({hasText:b.name});await own.getByRole('button',{name:'Escribir reseña'}).click();await own.getByLabel('Su opinión').fill('QA experiencia respetuosa y comunicación clara.');const reviewResponse=ap.waitForResponse(response=>response.url().includes('/api/v1/social/')&&response.request().method()==='POST');await own.getByRole('button',{name:/Enviar rese/}).click();const sentReview=await reviewResponse;assert.equal(sentReview.status(),200,await sentReview.text());await ar.getByText('Reseña enviada a moderación. Se respetará el plazo de publicación.',{exact:true}).waitFor();
 const aItem=(await get(ac,'encounters')).items[0],bItem=(await get(bc,'encounters')).items[0];assert(aItem.reviewId);assert.equal((await get(guest,'social/'+b.id)).reviews.length,0);
 assert.equal((await post(staff,'admin/text-review',{kind:'review',id:aItem.reviewId,revision:0,decision:'approved'})).status(),200);assert.equal((await get(guest,'social/'+b.id)).reviews.length,0,'Approval cannot reveal the first opinion before release.');
 assert.equal((await post(bc,'social/'+a.id,{type:'review',id:randomUUID(),invitationId:bItem.invitationId,text:'QA opinión negativa respetuosa.',stars:1})).status(),200);
 const other=(await get(bc,'encounters')).items[0];assert.equal((await post(mc,'admin/text-review',{kind:'review',id:other.reviewId,revision:0,decision:'approved'})).status(),200);assert.equal((await get(guest,'social/'+a.id)).reviews[0].stars,1);assert.equal((await get(guest,'social/'+b.id)).reviews[0].stars,5);
 assert.equal((await post(ac,'social/'+b.id,{type:'review',id:randomUUID(),invitationId:aItem.invitationId,text:'QA duplicate',stars:5})).status(),403);
 await post(bc,'social/me',{type:'revoke',id:aItem.invitationId});assert.equal((await db.query('SELECT count(*)::int AS n FROM review_invitations WHERE encounter_id=$1',[pending.id])).rows[0].n,2);
 await db.query("INSERT INTO staff_roles(user_id,role) VALUES($1,'admin')",[a.id]);assert.equal((await post(ac,'admin/text-review',{kind:'review',id:aItem.reviewId,revision:1,decision:'approved'})).status(),403);assert.equal((await post(ac,'admin/actions',{action:'hide-review',id:aItem.reviewId,reason:'QA participant cannot hide own encounter feedback'})).status(),403);await db.query('DELETE FROM staff_roles WHERE user_id=$1',[a.id]);
 assert.equal((await post(cc,'admin/reputation',{action:'invalidate',id:pending.id,revision:1,reason:'QA unauthorized attempt'})).status(),403);
 assert.equal((await post(staff,'admin/reputation',{action:'invalidate',id:pending.id,revision:1,reason:'QA invalidation after confirmed manipulation'})).status(),200);assert.equal((await get(guest,'social/'+b.id)).reviews.length,0);
 assert.equal((await post(staff,'admin/reputation',{action:'restore-encounter',id:pending.id,revision:2,reason:'QA restoration after evidence reviewed'})).status(),200);assert.equal((await get(guest,'social/'+b.id)).reviews.length,1);
 for(let index=0;index<4;index++){
  const author=await person('Trajectory '+index),pair=(await db.query('SELECT LEAST($1::text,$2::text) AS low,GREATEST($1::text,$2::text) AS high',[b.id,author.id])).rows[0],conversation=randomUUID(),encounter=randomUUID(),one=randomUUID(),two=randomUUID();
  await db.query("INSERT INTO conversations(id,user_low,user_high,kind) VALUES($1,$2,$3,'match')",[conversation,pair.low,pair.high]);await db.query("INSERT INTO encounters(id,conversation_id,user_low,user_high,requested_by,status,low_confirmed_at,high_confirmed_at,confirmed_at) VALUES($1,$2,$3,$4,$3,'confirmed',now(),now(),now())",[encounter,conversation,pair.low,pair.high]);await db.query('INSERT INTO review_invitations(id,owner_id,recipient_id,encounter_id) VALUES($1,$2,$3,$4),($5,$3,$2,$4)',[one,b.id,author.id,encounter,two]);await db.query("INSERT INTO reviews(id,invitation_id,body,stars,moderation_state,moderated_at) VALUES($1,$2,'QA valid trajectory fixture',5,'approved',now()),($3,$4,'QA reciprocal fixture',5,'approved',now())",[randomUUID(),one,randomUUID(),two]);
 }
 assert.equal((await get(bc,'reputation')).progress.level,'vip');await refreshTrajectory(db,100,ids);assert((await get(bc,'notifications')).items.some(item=>item.title==='Obtuvo VIP por trayectoria'));assert(await notifyReleasedReviews(db,100,ids)>0);assert.equal(await notifyReleasedReviews(db,100,ids),0,'A publication notice is delivered only once.');assert((await get(bc,'notifications')).items.some(item=>item.kind==='review-published'));
 assert.equal((await get(guest,'profiles/'+b.id)).vipLevel,'vip');
 assert.equal((await post(staff,'admin/reputation',{action:'restrict',userId:b.id,revision:0,reason:'QA confirmed trajectory abuse investigation'})).status(),200);assert.equal((await get(bc,'reputation')).progress.level,'none');assert.equal((await post(staff,'admin/reputation',{action:'restore',userId:b.id,revision:1,reason:'QA restriction removed after review'})).status(),200);assert.equal((await get(bc,'reputation')).progress.level,'vip');
 await br.getByRole('button',{name:'Actualizar reseñas y trayectoria'}).click();await br.getByText('VIP por trayectoria',{exact:true}).waitFor();await br.getByText('¿Cómo funcionan las reseñas, VIP y VIP+?',{exact:true}).click();await br.screenshot({path:'.data/qa/stage2/reputation-mobile.png'});assert.equal(await bp.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const adminPage=await staff.newPage();await adminPage.goto(qa.origin+'/admin?section=reputation');await adminPage.getByRole('heading',{name:'Encuentros y VIP',exact:true}).waitFor();await adminPage.getByRole('region',{name:'Tabla de Trayectoria de usuarios'}).waitFor();await adminPage.screenshot({path:'.data/qa/stage2/backoffice.png',fullPage:true});assert.equal((await sc.request.get(qa.origin+'/api/v1/admin/reputation')).status(),403);
 assert.equal((await post(ac,'admin/paypal-sandbox',{action:'initialize'})).status(),403);assert.equal((await post(mc,'admin/paypal-sandbox',{action:'initialize'})).status(),403);
 const initialization=await post(staff,'admin/paypal-sandbox',{action:'initialize'});assert.equal(initialization.status(),200);assert.equal((await initialization.json()).clientId,'qa-client');
 const key=randomUUID(),createPayload={action:'create',packageId:'centenarios-100',requestKey:key},createOne=await post(staff,'admin/paypal-sandbox',createPayload);assert.equal(createOne.status(),200,await createOne.text());const order=(await createOne.json()).orderId;
 assert.equal((await (await post(staff,'admin/paypal-sandbox',createPayload)).json()).orderId,order);assert.equal(creates,1);assert.equal((await post(staff,'admin/paypal-sandbox',{...createPayload,packageId:'centenarios-200'})).status(),409);
 const secondStaffUser=await person('Other administrator','admin'),otherStaff=await login(secondStaffUser);assert.equal((await post(otherStaff,'admin/paypal-sandbox',{action:'capture',orderId:order})).status(),404);
 const duplicate=await Promise.all([post(staff,'admin/paypal-sandbox',{action:'capture',orderId:order}),post(staff,'admin/paypal-sandbox',{action:'capture',orderId:order})]);for(const response of duplicate){assert.equal(response.status(),200,await response.text());assert.deepEqual({...await response.json(),captureId:undefined},{state:'completed',sandbox:true,credited:false,captureId:undefined});}assert.equal(captures,1);
 const pendingOrder=(await (await post(staff,'admin/paypal-sandbox',{action:'create',packageId:'centenarios-200',requestKey:randomUUID()})).json()).orderId;assert.equal((await (await post(staff,'admin/paypal-sandbox',{action:'capture',orderId:pendingOrder})).json()).state,'pending');const capturesBefore=captures;assert.equal((await (await post(staff,'admin/paypal-sandbox',{action:'capture',orderId:pendingOrder})).json()).state,'completed');assert.equal(captures,capturesBefore);
 const badOrder=(await (await post(staff,'admin/paypal-sandbox',{action:'create',packageId:'centenarios-1000',requestKey:randomUUID()})).json()).orderId;assert.equal((await post(staff,'admin/paypal-sandbox',{action:'capture',orderId:badOrder})).status(),503);assert.equal((await db.query('SELECT state FROM paypal_sandbox_orders WHERE paypal_order_id=$1',[badOrder])).rows[0].state,'created');
 await staff.route('https://www.sandbox.paypal.com/web-sdk/v6/core',route=>route.fulfill({contentType:'application/javascript',body:`window.paypal={createInstance:async()=>({findEligibleMethods:async()=>({isEligible:()=>true}),createCardFieldsOneTimePaymentSession:()=>({createCardFieldsComponent:({placeholder})=>{const frame=document.createElement('iframe');frame.title=placeholder;return frame;},submit:async orderId=>({state:'succeeded',data:{orderId}})}),createPayPalOneTimePaymentSession:handlers=>({start:async(_,order)=>{const value=await order;await handlers.onApprove(value);}})})};`}));
 await adminPage.goto(qa.origin+'/admin?section=settings');const checkout=adminPage.locator('.paypal-sandbox-test');await checkout.getByRole('heading',{name:'Probar Expanded Checkout'}).waitFor();await checkout.getByRole('button',{name:'Pagar con tarjeta de prueba'}).waitFor();await checkout.getByLabel('Código postal de facturación').fill('01000');await checkout.getByRole('button',{name:'Pagar con tarjeta de prueba'}).click();await checkout.getByText('Pago sandbox capturado correctamente. No se abona saldo real en esta etapa.',{exact:true}).waitFor();await checkout.screenshot({path:'.data/qa/stage2/paypal-test.png'});
 console.log('PASS stage 2: mutual confirmation UI, privacy, moderation/release, negative opinions, duplicate protection, VIP progression, notices, admin restrictions/restoration, authorization, sandbox create/capture, ownership, exact amounts, concurrency and pending reconciliation; simulated provider only.');
}catch(error){console.error('Stage 2 assertion failed:',error);throw error;}finally{
 try{
 if(browser)await browser.close();
 if(ids.length){await db.query('DELETE FROM reports WHERE reporter_id=ANY($1::text[]) OR review_id IN(SELECT r.id FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id WHERE i.owner_id=ANY($1::text[]) OR i.recipient_id=ANY($1::text[]))',[ids]);await db.query('DELETE FROM reviews WHERE invitation_id IN(SELECT id FROM review_invitations WHERE owner_id=ANY($1::text[]) OR recipient_id=ANY($1::text[]))',[ids]);await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[]) OR target_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);}
 }finally{
  try{await db.end();}finally{
   try{if(qa)await qa.stop();}finally{await new Promise(resolve=>provider.close(resolve));}
  }
 }
}
