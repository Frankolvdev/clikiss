import {randomUUID} from 'node:crypto';
import {COMMERCE_PRODUCTS,CommerceError} from './commerce-catalog.mjs';
import {moderationNotice} from './commerce-notifications.mjs';

export async function lockWallet(client,userId){
 await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,384621))',[userId]);
 await client.query('INSERT INTO wallets(user_id) VALUES($1) ON CONFLICT DO NOTHING',[userId]);
 return (await client.query("SELECT w.*,(w.frozen OR EXISTS(SELECT 1 FROM centenario_disputes d JOIN centenario_orders o ON o.id=d.order_id WHERE o.user_id=w.user_id AND d.status<>'RESOLVED')) AS frozen FROM wallets w WHERE user_id=$1 FOR UPDATE OF w",[userId])).rows[0];
}
async function movement(client,userId,key,kind,amount,description,reference=null){
 return (await client.query('INSERT INTO wallet_movements(id,user_id,event_key,kind,amount,description,reference) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(event_key) DO NOTHING RETURNING id',[randomUUID(),userId,key,kind,amount,description,reference])).rows[0];
}
export async function settleExpiry(client,userId){
 const lots=(await client.query('SELECT id,remaining FROM wallet_lots WHERE user_id=$1 AND expires_at<=now() AND remaining>0 FOR UPDATE',[userId])).rows;
 for(const lot of lots){await movement(client,userId,'expiry:'+lot.id,'expiry',-lot.remaining,'Vencimiento de saldo promocional',lot.id);await client.query('UPDATE wallet_lots SET remaining=0 WHERE id=$1',[lot.id]);}
}
export async function creditWallet(client,userId,{key,amount,source,description,reference=null}){
 if(!Number.isSafeInteger(amount)||amount<=0||!['purchased','promotional'].includes(source))throw new Error('INVALID_WALLET_CREDIT');
 const wallet=await lockWallet(client,userId);await settleExpiry(client,userId);
 if(!await movement(client,userId,key,source==='purchased'?'topup':'reward',amount,description,reference))return false;
 const offset=source==='purchased'?Math.min(wallet.debt,amount):0;
 await client.query("INSERT INTO wallet_lots(id,user_id,source,original,remaining,event_key,expires_at) VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $3='promotional' THEN now()+interval '90 days' END)",[randomUUID(),userId,source,amount,amount-offset,key]);
 if(offset)await client.query('UPDATE wallets SET debt=debt-$2 WHERE user_id=$1',[userId,offset]);
 await moderationNotice(client,userId,{eventKey:'wallet:'+key,kind:'wallet',title:source==='purchased'?(wallet.environment==='sandbox'?'Centenarios de prueba abonados':'Centenarios abonados'):'Recibió una recompensa',body:`${description}: ${amount} centenarios${wallet.environment==='sandbox'?' sandbox':''}.${offset?' Parte del abono compensa un saldo pendiente por devolución.':''}`,link:'/?section=wallet'});
 return true;
}
export async function walletSummary(client,userId){
 const wallet=(await client.query("SELECT referral_code AS \"referralCode\",debt,(w.frozen OR EXISTS(SELECT 1 FROM centenario_disputes d JOIN centenario_orders o ON o.id=d.order_id WHERE o.user_id=w.user_id AND d.status<>'RESOLVED')) AS frozen,freeze_reason AS \"freezeReason\" FROM wallets w WHERE user_id=$1",[userId])).rows[0];
 const balances=(await client.query("SELECT COALESCE(sum(remaining) FILTER(WHERE source='purchased'),0)::int AS purchased,COALESCE(sum(remaining) FILTER(WHERE source='promotional'),0)::int AS promotional,min(expires_at) FILTER(WHERE remaining>0) AS \"nextExpiry\" FROM wallet_lots WHERE user_id=$1 AND (expires_at IS NULL OR expires_at>now())",[userId])).rows[0];
 const entitlements=(await client.query('SELECT benefit,expires_at AS "expiresAt",wallet_has_benefit(user_id,benefit) AS active FROM wallet_entitlements WHERE user_id=$1 ORDER BY benefit',[userId])).rows;
 const specialLikes=(await client.query("SELECT COALESCE(sum(p.units-(SELECT count(*) FROM wallet_special_likes l WHERE l.purchase_id=p.id)),0)::int AS n FROM wallet_purchases p WHERE p.user_id=$1 AND p.product_id IN('special-like','special-likes-5') AND p.status='active'",[userId])).rows[0].n;
 const milestones=(await client.query(`SELECT p.name<>'' AND p.bio<>'' AND char_length(p.bio)>=20 AND p.location<>'' AND p.gender<>'' AND p.gem IS NOT NULL AND cardinality(p.interests)>0 AND media_is_public(p.avatar_id) AS complete,
 identity_verified_without_exemption(p.user_id) AND NOT p.synthetic AND p.suspended_at IS NULL AS verified,
 p.published AND NOT p.synthetic AND p.suspended_at IS NULL AND (media_is_public(p.avatar_id) OR media_is_public(p.card_photo_id)) AS "publicPhoto" FROM profiles p WHERE p.user_id=$1`,[userId])).rows[0]??{complete:false,verified:false};
 const customization=(await client.query("SELECT theme FROM wallet_customization WHERE user_id=$1 AND wallet_has_benefit(user_id,'customization')",[userId])).rows[0]?.theme??null;
 return {...wallet,...balances,total:balances.purchased+balances.promotional,spendable:wallet.frozen||wallet.debt?0:balances.purchased+balances.promotional,entitlements,specialLikes,milestones,customization};
}
export async function purchaseBenefit(client,userId,productId,requestKey){
 const product=COMMERCE_PRODUCTS.find(item=>item.id===productId);
 if(!product||product.disabled)throw new CommerceError('PRODUCT_UNAVAILABLE','Este beneficio todavía no está disponible.');
 const wallet=await lockWallet(client,userId);await settleExpiry(client,userId);
 const existing=(await client.query('SELECT * FROM wallet_purchases WHERE user_id=$1 AND request_key=$2',[userId,requestKey])).rows[0];
 if(existing){if(existing.product_id!==productId)throw new CommerceError('REQUEST_CONFLICT','Esta solicitud corresponde a otro beneficio.',409);return existing;}
 if(wallet.frozen||wallet.debt)throw new CommerceError('WALLET_BLOCKED','Su cartera tiene una revisión o un saldo pendiente por devolución. Contacte con soporte.',409);
 if(product.id==='featured-30m'){
  const state=(await client.query(`SELECT s.*,COALESCE(discovery_bonus($1),0) AS bonus,
   EXISTS(SELECT 1 FROM profiles p WHERE p.user_id=$1 AND p.published AND NOT p.synthetic AND p.suspended_at IS NULL AND identity_verified_without_exemption($1) AND (media_is_public(p.avatar_id) OR media_is_public(p.card_photo_id))) AS eligible FROM visibility_settings s WHERE id FOR SHARE OF s`,[userId])).rows[0];
  if(!state?.enabled)throw new CommerceError('VISIBILITY_DISABLED','La visibilidad destacada está desactivada. No se realizará ningún cargo.',409);
  if(!state.eligible)throw new CommerceError('PROFILE_NOT_ELIGIBLE','Necesita identidad vigente y una foto aprobada en un perfil público antes de destacar.',403);
  if(Number(state.bonus)>=Number(state.boost_extra))throw new CommerceError('ALREADY_INCLUDED','Ya dispone del mismo refuerzo de un destacado. No necesita comprar otro.',409);
 }
 if(product.verification){const eligibility=(await client.query("SELECT identity_verified_without_exemption($1) AND NOT EXISTS(SELECT 1 FROM profiles WHERE user_id=$1 AND (synthetic OR suspended_at IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM vip_restrictions WHERE user_id=$1 AND active) AS allowed,vip_progress($1)->>'level' AS earned",[userId])).rows[0];if(!eligibility.allowed)throw new CommerceError('IDENTITY_REQUIRED','Necesita identidad y mayoría de edad verificadas y vigentes para comprar VIP.',403);if(eligibility.earned==='vip-plus'||eligibility.earned==='vip'&&product.benefit==='vip')throw new CommerceError('ALREADY_INCLUDED','Ya dispone de este nivel por trayectoria. No necesita comprarlo.',409);}
 if(product.verification&&product.id!=='featured-30m'){
  const visibility=(await client.query('SELECT s.enabled,p.published AND (media_is_public(p.avatar_id) OR media_is_public(p.card_photo_id)) AS eligible FROM visibility_settings s CROSS JOIN profiles p WHERE s.id AND p.user_id=$1 FOR SHARE OF s',[userId])).rows[0];
  if(!visibility?.enabled)throw new CommerceError('VISIBILITY_DISABLED','La visibilidad está desactivada. No se realizará ningún cargo.',409);
  if(!visibility.eligible)throw new CommerceError('PROFILE_NOT_ELIGIBLE','Necesita un perfil público con una foto aprobada para que su membresía pueda darle visibilidad.',403);
 }
 if(product.benefit){
  const benefits=product.benefit==='plus'||product.benefit==='filters'?['plus','filters']:['vip','vip-plus'].includes(product.benefit)?['vip','vip-plus']:[product.benefit];
  if((await client.query('SELECT 1 FROM wallet_entitlements WHERE user_id=$1 AND benefit=ANY($2::text[]) AND expires_at>now()',[userId,benefits])).rowCount)throw new CommerceError('ALREADY_INCLUDED','Ya tiene este beneficio activo o incluido. Puede volver a comprar cuando termine su vigencia.',409);
 }
 const lots=(await client.query('SELECT * FROM wallet_lots WHERE user_id=$1 AND remaining>0 AND (expires_at IS NULL OR expires_at>now()) ORDER BY expires_at ASC NULLS LAST,created_at,id FOR UPDATE',[userId])).rows;
 if(lots.reduce((sum,lot)=>sum+lot.remaining,0)<product.cost)throw new CommerceError('INSUFFICIENT_FUNDS','No tiene suficientes centenarios. Puede consultar los paquetes disponibles.',409);
 const id=randomUUID(),purchase=(await client.query("INSERT INTO wallet_purchases(id,user_id,request_key,product_id,cost,units,expires_at) VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $7::int IS NOT NULL OR $8::int IS NOT NULL THEN now()+make_interval(days=>COALESCE($7,0),mins=>COALESCE($8,0)) END) RETURNING *",[id,userId,requestKey,productId,product.cost,product.units??1,product.days??null,product.minutes??null])).rows[0];
 let remaining=product.cost;
 for(const lot of lots){if(!remaining)break;const units=Math.min(remaining,lot.remaining);await client.query('UPDATE wallet_lots SET remaining=remaining-$2 WHERE id=$1',[lot.id,units]);await client.query('INSERT INTO wallet_allocations(purchase_id,lot_id,amount) VALUES($1,$2,$3)',[id,lot.id,units]);remaining-=units;}
 await movement(client,userId,'purchase:'+id,'purchase',-product.cost,product.name,id);
 if(product.benefit)await client.query('INSERT INTO wallet_entitlements(user_id,benefit,expires_at) VALUES($1,$2,$3) ON CONFLICT(user_id,benefit) DO UPDATE SET expires_at=EXCLUDED.expires_at,expiry_notified_at=NULL',[userId,product.benefit,purchase.expires_at]);
 await moderationNotice(client,userId,{eventKey:'purchase:'+id,kind:'wallet',title:'Beneficio activado',body:`${product.name}: ${product.cost} centenarios${wallet.environment==='sandbox'?' sandbox':''}. Sin renovación automática.`,link:'/?section=wallet'});
 return purchase;
}
export async function refundBenefit(client,purchaseId,actorId,reason){
 const initial=(await client.query('SELECT user_id FROM wallet_purchases WHERE id=$1',[purchaseId])).rows[0];if(!initial)throw new CommerceError('NOT_FOUND','Compra no disponible.',404);
 const wallet=await lockWallet(client,initial.user_id);await settleExpiry(client,initial.user_id);
 const purchase=(await client.query('SELECT * FROM wallet_purchases WHERE id=$1 FOR UPDATE',[purchaseId])).rows[0];if(purchase.status==='refunded')return {restored:0,duplicate:true};
 if(purchase.user_id===actorId)throw new CommerceError('SELF_REVIEW','Otra persona del equipo debe revisar su compra.',403);
 if((await client.query('SELECT 1 FROM wallet_special_likes WHERE purchase_id=$1',[purchaseId])).rowCount)throw new CommerceError('BENEFIT_USED','Este paquete ya se utilizó. Requiere revisión de soporte.',409);
 const product=COMMERCE_PRODUCTS.find(item=>item.id===purchase.product_id);
 const allocations=(await client.query('SELECT a.*,l.expires_at,l.source FROM wallet_allocations a JOIN wallet_lots l ON l.id=a.lot_id WHERE a.purchase_id=$1 FOR UPDATE OF l',[purchaseId])).rows;
 let restored=0;
 for(const allocation of allocations){
  if(allocation.expires_at&&new Date(allocation.expires_at)<=new Date())continue;
  const debt=(await client.query('SELECT debt FROM wallets WHERE user_id=$1',[purchase.user_id])).rows[0].debt;
  const offset=allocation.source==='purchased'?Math.min(debt,allocation.amount):0;
  if(offset)await client.query('UPDATE wallets SET debt=debt-$2 WHERE user_id=$1',[purchase.user_id,offset]);
  await client.query('INSERT INTO wallet_lots(id,user_id,source,original,remaining,event_key,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),purchase.user_id,allocation.source,allocation.amount,allocation.amount-offset,'benefit-refund:'+purchase.id+':'+allocation.lot_id,allocation.expires_at]);
  restored+=allocation.amount;
 }
 await client.query("UPDATE wallet_purchases SET status='refunded' WHERE id=$1",[purchaseId]);
 // Entitlements store the purchase's JavaScript Date (millisecond precision). Preserve later renewals.
 if(product?.benefit)await client.query("UPDATE wallet_entitlements SET expires_at=now() WHERE user_id=$1 AND benefit=$2 AND date_trunc('milliseconds',expires_at)=(SELECT date_trunc('milliseconds',expires_at) FROM wallet_purchases WHERE id=$3)",[purchase.user_id,product.benefit,purchase.id]);
 await movement(client,purchase.user_id,'refund-benefit:'+purchase.id,'refund',restored,'Reintegro de '+(product?.name??purchase.product_id),purchase.id);
 await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[actorId,'wallet.refund-benefit',purchase.id,JSON.stringify({reason,restored})]);
 await moderationNotice(client,purchase.user_id,{eventKey:'refund-benefit:'+purchase.id,kind:'wallet',title:'Compra de beneficio reintegrada',body:`Se reintegraron ${restored} centenarios${wallet.environment==='sandbox'?' sandbox':''} conservando su vencimiento original. ${reason}`,link:'/?section=wallet'});
 return {restored};
}
export async function awardMilestones(client,userId){
 const state=await walletSummary(client,userId);
 if(!state.milestones.verified)return;
 await creditWallet(client,userId,{key:'reward:verified:'+userId,amount:20,source:'promotional',description:'Primera verificación aprobada'});
 if(state.milestones.complete)await creditWallet(client,userId,{key:'reward:profile:'+userId,amount:10,source:'promotional',description:'Perfil completo con foto aprobada'});
}
