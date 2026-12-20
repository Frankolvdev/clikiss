import {commerceEnvironment,commerceReadiness,assertCommercePayments,COMMERCE_TERMS_VERSION} from '../shared/commerce-environment.mjs';
import 'server-only';
import {z} from 'zod';
import {commerceDatabase as database} from './commerce-db';
import {body,HttpError,json,requireUser} from './http';
import {ensureProfile} from './profiles';
import {COMMERCE_PRODUCTS,CommerceError} from '../shared/commerce-catalog.mjs';
import {CENTENARIO_PACKAGES} from '../shared/centenario-packages';
import {customCentenarioPackage} from '../shared/centenario-amount.mjs';
import {lockWallet,settleExpiry,walletSummary,purchaseBenefit,awardMilestones} from '../shared/centenario-wallet.mjs';
import {claimReferral} from '../shared/centenario-rewards.mjs';
import {PayPalRestClient,PayPalSandboxError,paypalCredentials} from '../shared/paypal-sandbox.mjs';
import {reconcileOrder} from '../shared/centenario-payments.mjs';
import {moderationNotice} from '../shared/commerce-notifications.mjs';
import {allowRequest} from './access';

export async function commerce(request:Request){
 try{
  commerceEnvironment();const user=await requireUser(request);await ensureProfile(user.id,user.name);const db=database();
  const value=request.method==='GET'?null:await body(request,z.discriminatedUnion('action',[
   z.object({action:z.literal('purchase'),productId:z.string().max(80),requestKey:z.uuid(),acceptTerms:z.boolean().optional(),termsVersion:z.string().max(80).optional()}),
   z.object({action:z.literal('initialize')}),
   z.object({action:z.literal('create'),packageId:z.string().max(80),centenarios:z.number().int().optional(),requestKey:z.uuid(),acceptTerms:z.boolean().optional(),termsVersion:z.string().max(80).optional()}),
   z.object({action:z.literal('capture'),orderId:z.string().regex(/^[a-z0-9]{5,64}$/i)}),
   z.object({action:z.literal('referral'),code:z.uuid()}),
   z.object({action:z.literal('theme'),theme:z.enum(['rose','gold','violet','ocean'])}),
   z.object({action:z.literal('special-like'),targetId:z.string().min(1).max(128),requestKey:z.uuid()}),
  ]));
  if(value&&['initialize','create','capture'].includes(value.action)&&!await allowRequest('commerce-payments',user.id,20))throw new HttpError(429,'Espere un momento antes de realizar otra operación de pago.');
  if(value&&['initialize','create'].includes(value.action))assertCommercePayments();
  const live=commerceEnvironment()==='live';
  if(live&&(value?.action==='purchase'||value?.action==='create')&&(value.acceptTerms!==true||value.termsVersion!==COMMERCE_TERMS_VERSION))throw new HttpError(400,'Acepte las condiciones comerciales vigentes antes de confirmar.','COMMERCE_TERMS_REQUIRED');
  if(value?.action==='initialize'){const gateway=new PayPalRestClient();await gateway.token();return json({clientId:paypalCredentials().clientId,environment:commerceEnvironment(),termsVersion:COMMERCE_TERMS_VERSION});}
  // Persist create request IDs before network calls so an uncertain response can be retried safely.
  if(value?.action==='create'){
   const pack=value.packageId==='custom'?customCentenarioPackage(value.centenarios):value.centenarios===undefined?CENTENARIO_PACKAGES.find(item=>item.id===value.packageId):null;
   if(!pack)throw new HttpError(400,'Elija un paquete o una cantidad entera entre 40 y 100,000 centenarios (mínimo $20 MXN).');
   await db.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING',[user.id]);
   await db.query('INSERT INTO centenario_orders(id,user_id,request_key,package_id,centenarios,amount_minor,currency,create_request_id,capture_request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(user_id,request_key) DO NOTHING',[crypto.randomUUID(),user.id,value.requestKey,pack.id,pack.centenarios,pack.amountMinor,pack.currency,crypto.randomUUID(),crypto.randomUUID()]);
  }
  const client=await db.connect();
  try{
   await client.query('BEGIN');let result:unknown;
   if(live&&value&&['purchase','create'].includes(value.action)){
    await client.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING',[user.id]);
    await client.query('INSERT INTO commerce_acceptances(user_id,version) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET version=EXCLUDED.version,accepted_at=now()',[user.id,COMMERCE_TERMS_VERSION]);
   }
   if(value?.action==='create'){
    const row=(await client.query('SELECT * FROM centenario_orders WHERE user_id=$1 AND request_key=$2 FOR UPDATE',[user.id,value.requestKey])).rows[0];
    const wallet=await lockWallet(client,user.id);if(wallet.frozen)throw new HttpError(409,'Su cartera requiere revisión antes de recargar.');
    if(row.package_id!==value.packageId||value.packageId==='custom'&&row.centenarios!==value.centenarios)throw new HttpError(409,'La solicitud corresponde a otro paquete o cantidad.');
    if(!row.paypal_order_id){const remote=await new PayPalRestClient().create(row);if(typeof remote.id!=='string'||!/^[a-z0-9]{5,64}$/i.test(remote.id))throw new HttpError(503,'Respuesta de PayPal no válida.');await client.query("UPDATE centenario_orders SET paypal_order_id=$2,state='created' WHERE id=$1",[row.id,remote.id]);row.paypal_order_id=remote.id;}
    result={orderId:row.paypal_order_id};
   }else if(value?.action==='capture'){
    const order=(await client.query('SELECT id FROM centenario_orders WHERE user_id=$1 AND paypal_order_id=$2',[user.id,value.orderId])).rows[0];if(!order)throw new HttpError(404,'Orden no disponible.');
    result=await reconcileOrder(client,order.id,{capture:commerceReadiness().paymentsEnabled});
   }else{
    await lockWallet(client,user.id);await settleExpiry(client,user.id);await awardMilestones(client,user.id);
    if(!value){
     const params=new URL(request.url).searchParams,page=z.coerce.number().int().min(0).max(10000).parse(params.get('page')??0);
     const movements=(await client.query('SELECT id,kind,amount,description,created_at AS "createdAt" FROM wallet_movements WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 30 OFFSET $2',[user.id,page*30])).rows;
     const purchases=(await client.query('SELECT id,product_id AS "productId",cost,expires_at AS "expiresAt",status,created_at AS "createdAt" FROM wallet_purchases WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 30',[user.id])).rows;
     const orders=(await client.query('SELECT id,package_id AS "packageId",paypal_order_id AS "orderId",centenarios,state,credited_at AS "creditedAt",created_at AS "createdAt" FROM centenario_orders WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 20',[user.id])).rows;
     const incomingLikes=(await client.query(`SELECT l.user_id AS id,p.name FROM wallet_special_likes l JOIN profiles p ON p.user_id=l.user_id
      WHERE l.target_id=$1 AND p.published AND p.suspended_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=$1 AND b.target_id=l.user_id) OR (b.user_id=l.user_id AND b.target_id=$1)) ORDER BY l.created_at DESC,l.id LIMIT 30`,[user.id])).rows;
     const referral=(await client.query("SELECT (SELECT referrer_id FROM wallet_referrals WHERE invitee_id=$1) IS NOT NULL AS registered,(SELECT count(*)::int FROM wallet_movements WHERE user_id=$1 AND event_key LIKE 'reward:referral:%:referrer' AND created_at>=date_trunc('month',now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City') AS rewarded",[user.id])).rows[0];
     const visibility=(await client.query('SELECT s.enabled,s.boost_extra AS "boostExtra",s.free_percent AS "freePercent",COALESCE(discovery_bonus($1),0) AS bonus FROM visibility_settings s WHERE id',[user.id])).rows[0];
     result={wallet:await walletSummary(client,user.id),movements,purchases,orders,referral,incomingLikes,products:COMMERCE_PRODUCTS.map(product=>product.verification&&!visibility.enabled?{...product,disabled:true,disabledReason:'La visibilidad está temporalmente desactivada. No se realizará ningún cargo.'}:product.id==='featured-30m'?{...product,disabled:!visibility.enabled||Number(visibility.bonus)>=Number(visibility.boostExtra),disabledReason:!visibility.enabled?'Temporalmente desactivado':'Refuerzo ya incluido'}:product),visibility,environment:commerceEnvironment(),paymentsEnabled:commerceReadiness().paymentsEnabled,termsVersion:COMMERCE_TERMS_VERSION};
    }else if(value.action==='purchase')result={purchase:await purchaseBenefit(client,user.id,value.productId,value.requestKey)};
    else if(value.action==='referral')result=await claimReferral(client,user.id,value.code);
    else if(value.action==='theme'){
     if(!(await client.query("SELECT wallet_has_benefit($1,'customization') AS allowed",[user.id])).rows[0].allowed)throw new HttpError(403,'Active la personalización para elegir un color.');
     await client.query('INSERT INTO wallet_customization(user_id,theme) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET theme=EXCLUDED.theme',[user.id,value.theme]);result={ok:true};
     await client.query("SELECT pg_notify('conecta_notifications',json_build_object('type','account','userId',$1::text)::text)",[user.id]);
    }else if(value.action==='special-like'){
     if(user.id===value.targetId)throw new HttpError(400,'Elija a otra persona.');
     const previous=(await client.query('SELECT target_id FROM wallet_special_likes WHERE user_id=$1 AND request_key=$2',[user.id,value.requestKey])).rows[0];
     if(previous){if(previous.target_id!==value.targetId)throw new HttpError(409,'Solicitud ya utilizada.');result={ok:true};}
     else{
      const state=await walletSummary(client,user.id);if(state.frozen||state.debt)throw new HttpError(409,'Su cartera requiere revisión.');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[[user.id,value.targetId].sort().join(':')]);
      const target=(await client.query('SELECT 1 FROM profiles WHERE user_id=$2 AND published AND suspended_at IS NULL AND NOT EXISTS(SELECT 1 FROM user_blocks WHERE (user_id=$1 AND target_id=$2) OR (user_id=$2 AND target_id=$1))',[user.id,value.targetId])).rowCount;
      if(!target)throw new HttpError(404,'Perfil no disponible.');
      if((await client.query('SELECT 1 FROM wallet_special_likes WHERE user_id=$1 AND target_id=$2',[user.id,value.targetId])).rowCount)throw new HttpError(409,'Ya envió un like especial a esta persona.');
      const stock=(await client.query("SELECT p.id FROM wallet_purchases p WHERE user_id=$1 AND status='active' AND product_id IN('special-like','special-likes-5') AND units>(SELECT count(*) FROM wallet_special_likes WHERE purchase_id=p.id) ORDER BY created_at,p.id LIMIT 1 FOR UPDATE",[user.id])).rows[0];
      if(!stock)throw new HttpError(409,'No tiene likes especiales disponibles.');
      await client.query('INSERT INTO wallet_special_likes(id,user_id,target_id,purchase_id,request_key) VALUES($1,$2,$3,$4,$5)',[crypto.randomUUID(),user.id,value.targetId,stock.id,value.requestKey]);
      await client.query("INSERT INTO profile_interests(user_id,target_id,kind) VALUES($1,$2,'like') ON CONFLICT(user_id,target_id) DO UPDATE SET kind='like'",[user.id,value.targetId]);
      const mutual=(await client.query("SELECT 1 FROM profile_interests WHERE user_id=$1 AND target_id=$2 AND kind='like'",[value.targetId,user.id])).rowCount;
      if(mutual)await client.query("INSERT INTO conversations(id,user_low,user_high,kind) VALUES($1,LEAST($2::text,$3::text),GREATEST($2::text,$3::text),'match') ON CONFLICT(user_low,user_high) DO UPDATE SET kind='match'",[crypto.randomUUID(),user.id,value.targetId]);
      await moderationNotice(client,value.targetId,{eventKey:'special-like:'+user.id+':'+value.targetId,kind:'special-like',title:'Recibió un like especial',body:`${user.name} quiere conocerle. Usted decide si corresponde al interés.`,link:'/?section=wallet'});result={ok:true,match:!!mutual};
     }
    }
   }
   await client.query('COMMIT');return json(result);
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }catch(error){if(error instanceof CommerceError||error instanceof PayPalSandboxError)throw new HttpError(error.status,error.message,error.code);if((error as {code?:string}).code==='PAYMENTS_DISABLED')throw new HttpError(503,(error as Error).message,'PAYMENTS_DISABLED');throw error;}
}
