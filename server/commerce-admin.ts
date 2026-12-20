import {commerceEnvironment,commerceReadiness} from '../shared/commerce-environment.mjs';
import {verifiedWebhookDate} from '../shared/commerce-evidence.mjs';
import 'server-only';
import {z} from 'zod';
import {commerceDatabase as database} from './commerce-db';
import {body,HttpError,json} from './http';
import {CommerceError} from '../shared/commerce-catalog.mjs';
import {PayPalRestClient,PayPalSandboxError} from '../shared/paypal-sandbox.mjs';
import {reconcileOrder,syncRefund} from '../shared/centenario-payments.mjs';
import {lockWallet,refundBenefit} from '../shared/centenario-wallet.mjs';
import {updateVisibilitySettings} from '../shared/visibility-settings.mjs';
import {moderationNotice} from '../shared/commerce-notifications.mjs';

export async function commerceAdmin(request:Request,actorId:string,role:string){
 if(!['admin','superadmin'].includes(role))throw new HttpError(403,'Solo administración puede gestionar la cartera.');
 try{
  commerceEnvironment();const db=database();
  if(request.method==='GET'){
   const params=new URL(request.url).searchParams,q=(params.get('q')??'').slice(0,100),page=z.coerce.number().int().min(0).max(10000).parse(params.get('page')??0),filter='%'+q+'%';
   const wallets=(await db.query(`SELECT w.user_id,COALESCE(u.name,'Cuenta eliminada') AS name,u.email,w.debt,w.frozen,w.freeze_reason,
    COALESCE((SELECT sum(remaining)::int FROM wallet_lots WHERE user_id=w.user_id AND (expires_at IS NULL OR expires_at>now())),0) AS balance
    FROM wallets w LEFT JOIN "user" u ON u.id=w.user_id WHERE $1='%%' OR u.name ILIKE $1 OR u.email ILIKE $1 ORDER BY w.created_at DESC,w.user_id LIMIT 30 OFFSET $2`,[filter,page*30])).rows;
   const orders=(await db.query(`SELECT o.id,COALESCE(u.name,'Cuenta eliminada') AS name,o.centenarios,o.amount_minor,o.state,o.credited_at,o.paypal_order_id,o.capture_id,o.refunded_units,o.created_at FROM centenario_orders o LEFT JOIN "user" u ON u.id=o.user_id WHERE $1='%%' OR u.name ILIKE $1 OR u.email ILIKE $1 OR o.paypal_order_id ILIKE $1 OR o.capture_id ILIKE $1 OR o.id::text ILIKE $1 ORDER BY o.created_at DESC,o.id LIMIT 30 OFFSET $2`,[filter,page*30])).rows;
   const purchases=(await db.query(`SELECT p.id,COALESCE(u.name,'Cuenta eliminada') AS name,p.product_id,p.cost,p.status,p.created_at FROM wallet_purchases p LEFT JOIN "user" u ON u.id=p.user_id WHERE $1='%%' OR u.name ILIKE $1 OR u.email ILIKE $1 ORDER BY p.created_at DESC,p.id LIMIT 30 OFFSET $2`,[filter,page*30])).rows;
   const movements=(await db.query(`SELECT m.id,COALESCE(u.name,'Cuenta eliminada') AS name,m.amount,m.kind,m.description,m.created_at FROM wallet_movements m LEFT JOIN "user" u ON u.id=m.user_id WHERE $1='%%' OR u.name ILIKE $1 OR u.email ILIKE $1 ORDER BY m.created_at DESC,m.id LIMIT 30 OFFSET $2`,[filter,page*30])).rows;
   const events=(await db.query('SELECT event_id,event_type,processed_at FROM centenario_webhooks ORDER BY processed_at DESC,event_id LIMIT 30 OFFSET $1',[page*30])).rows;
   const disputes=(await db.query('SELECT d.dispute_id,d.status,d.updated_at,u.name FROM centenario_disputes d JOIN centenario_orders o ON o.id=d.order_id LEFT JOIN "user" u ON u.id=o.user_id ORDER BY d.updated_at DESC LIMIT 30 OFFSET $1',[page*30])).rows;
   const visibility=(await db.query('SELECT enabled,boost_extra AS "boostExtra",free_percent AS "freePercent",rotation_minutes AS "rotationMinutes",revision FROM visibility_settings WHERE id')).rows[0];
   const distribution=(await db.query('SELECT source,sum(selections)::int AS selections FROM visibility_daily WHERE day>=CURRENT_DATE-7 GROUP BY source ORDER BY source')).rows;
   const evidence=(await db.query('SELECT * FROM commerce_launch_checks WHERE id')).rows[0];
   const checks={webhookVerifiedAt:verifiedWebhookDate(evidence)};
   return json({wallets,orders,purchases,movements,events,disputes,visibility,distribution,checks,readiness:commerceReadiness(),webhookConfigured:!!process.env.PAYPAL_WEBHOOK_ID?.trim(),environment:commerceEnvironment()});
  }
  const value=await body(request,z.discriminatedUnion('action',[
   z.object({action:z.literal('review-dispute'),disputeId:z.string().regex(/^[a-z0-9-]{1,128}$/i),release:z.boolean(),reason:z.string().trim().min(8).max(500)}),
   z.object({action:z.literal('visibility-settings'),enabled:z.boolean(),boostExtra:z.number().min(.5).max(10),freePercent:z.number().int().min(20).max(50),rotationMinutes:z.number().int().min(5).max(60),revision:z.number().int().min(0),reason:z.string().trim().min(8).max(500)}),
   z.object({action:z.enum(['freeze','unfreeze']),userId:z.string().min(1).max(128),reason:z.string().trim().min(8).max(500)}),
   z.object({action:z.enum(['reconcile','refund-benefit']),id:z.uuid(),reason:z.string().trim().min(8).max(500)}),
   z.object({action:z.literal('refund-payment'),id:z.uuid(),requestKey:z.uuid(),reason:z.string().trim().min(8).max(500)}),
  ]));
  const client=await db.connect();try{
   await client.query('BEGIN');
   const member=(await client.query('SELECT s.role,u."emailVerified",u."twoFactorEnabled" FROM staff_roles s JOIN "user" u ON u.id=s.user_id WHERE s.user_id=$1 FOR SHARE OF s,u',[actorId])).rows[0];
   if(!member||!['admin','superadmin'].includes(member.role)||!member.emailVerified||(process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'&&!member.twoFactorEnabled))throw new HttpError(403,'Sus permisos cambiaron.');
   let result:unknown={ok:true};
   if(value.action==='review-dispute'){
    const row=(await client.query('SELECT d.order_id,o.user_id FROM centenario_disputes d JOIN centenario_orders o ON o.id=d.order_id WHERE d.dispute_id=$1',[value.disputeId])).rows[0];if(!row)throw new HttpError(404,'Disputa no disponible.');
    if(row.user_id===actorId)throw new HttpError(403,'Otra persona del equipo debe revisar su disputa.');
    const provider=await new PayPalRestClient().request('/v1/customer/disputes/'+encodeURIComponent(value.disputeId));
    if(provider.dispute_id!==value.disputeId||provider.status!=='RESOLVED')throw new HttpError(409,'PayPal todavía no confirmó el cierre de la disputa.');
    await reconcileOrder(client,row.order_id);
    if(value.release)await client.query("UPDATE centenario_disputes SET status='RESOLVED',updated_at=now() WHERE dispute_id=$1",[value.disputeId]);
    await moderationNotice(client,row.user_id,{eventKey:'dispute-review:'+crypto.randomUUID(),kind:'wallet',title:'Revisión de liquidación de disputa',body:value.reason,link:'/?section=wallet'});
   }else if(value.action==='visibility-settings'){
    result=await updateVisibilitySettings(client,value);
   }else if(value.action==='freeze'||value.action==='unfreeze'){
    if(value.userId===actorId)throw new HttpError(403,'Otra persona del equipo debe revisar su cartera.');
    const wallet=await lockWallet(client,value.userId);if(wallet.closed_at)throw new HttpError(409,'La cuenta fue eliminada y su cartera permanece cerrada. Puede gestionar las devoluciones desde el historial.');await client.query('UPDATE wallets SET frozen=$2,freeze_reason=$3 WHERE user_id=$1',[value.userId,value.action==='freeze',value.reason]);
    await moderationNotice(client,value.userId,{eventKey:'wallet-review:'+crypto.randomUUID(),kind:'wallet',title:value.action==='freeze'?'Cartera en revisión':'Revisión de cartera actualizada',body:value.reason,link:'/?section=wallet'});
   }else if(value.action==='refund-benefit')result=await refundBenefit(client,value.id,actorId,value.reason);
   else if('id' in value){
    const order=(await client.query('SELECT * FROM centenario_orders WHERE id=$1 FOR UPDATE',[value.id])).rows[0];if(!order)throw new HttpError(404,'Orden no disponible.');
    if(order.user_id===actorId&&value.action!=='reconcile')throw new HttpError(403,'Otra persona del equipo debe revisar su devolución.');
    if(value.action==='reconcile')result=await reconcileOrder(client,order.id,{capture:commerceReadiness().paymentsEnabled});
    else if(value.action==='refund-payment'){
     if(!order.capture_id||!order.credited_at)throw new HttpError(409,'No hay una captura abonada para devolver.');
     const old=(await client.query('SELECT * FROM centenario_refunds WHERE request_key=$1',[value.requestKey])).rows[0];
     if(old&&old.order_id!==order.id)throw new HttpError(409,'Solicitud utilizada en otra orden.');
     const refundId=old?.id??crypto.randomUUID();
     if(!old){
      if((await client.query("SELECT 1 FROM centenario_refunds WHERE order_id=$1 AND state IN('pending','requested')",[order.id])).rowCount)throw new HttpError(409,'Ya existe una devolución pendiente para esta orden.');
      const refunded=(await client.query("SELECT COALESCE(sum(amount_minor),0)::int AS total FROM centenario_refunds WHERE order_id=$1 AND state='completed'",[order.id])).rows[0].total;
      if(refunded>=order.amount_minor)throw new HttpError(409,'El pago ya fue devuelto.');
      await client.query("INSERT INTO centenario_refunds(id,order_id,request_key,amount_minor,state,reason,actor_id) VALUES($1,$2,$3,$4,'requested',$5,$6)",[refundId,order.id,value.requestKey,order.amount_minor-refunded,value.reason,actorId]);
      // Commit the durable PayPal idempotency key before contacting the provider.
      await client.query('COMMIT');await client.query('BEGIN');await client.query('SELECT id FROM centenario_orders WHERE id=$1 FOR UPDATE',[order.id]);
     }
     const refund=(await client.query('SELECT * FROM centenario_refunds WHERE id=$1',[refundId])).rows[0];
     let providerId=refund.paypal_refund_id;
     const gateway=new PayPalRestClient();
     if(!providerId){const remote=await gateway.request('/v2/payments/captures/'+encodeURIComponent(order.capture_id)+'/refund','POST',{amount:{currency_code:'MXN',value:(refund.amount_minor/100).toFixed(2)},note_to_payer:order.environment==='sandbox'?'Devolución sandbox de centenarios':'Devolución de centenarios Clikiss'},refund.request_key);providerId=remote.id;if(typeof providerId!=='string'||!/^[a-z0-9]{5,64}$/i.test(providerId))throw new HttpError(503,'Devolución sin identificar.');await client.query("UPDATE centenario_refunds SET paypal_refund_id=$2,state='pending' WHERE id=$1",[refundId,providerId]);}
     result=await syncRefund(client,order.id,providerId,{gateway,actorId,reason:value.reason});
    }
   }
   await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[actorId,'commerce.'+value.action,'userId' in value?value.userId:'id' in value?value.id:'disputeId' in value?value.disputeId:'visibility-settings',JSON.stringify({reason:value.reason,environment:commerceEnvironment(),...('release' in value?{release:value.release}:{})})]);
   await client.query('COMMIT');return json(result);
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }catch(error){if(error instanceof CommerceError||error instanceof PayPalSandboxError)throw new HttpError(error.status,error.message,error.code);throw error;}
}
