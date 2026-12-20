import {PayPalRestClient} from './paypal-sandbox.mjs';
import {reconcileOrder,syncRefund,syncDispute} from './centenario-payments.mjs';
import {lockWallet,settleExpiry} from './centenario-wallet.mjs';
import {processRewards} from './centenario-rewards.mjs';
import {moderationNotice} from './commerce-notifications.mjs';
import {commerceReadiness} from './commerce-environment.mjs';

export async function commerceMaintenance(db,{limit=20,gateway=null,userIds=null}={}){
 if(!gateway){try{gateway=new PayPalRestClient();}catch{/* Rewards and expiry remain available without payment credentials. */}}
 const orders=gateway?(await db.query(`SELECT id FROM centenario_orders WHERE paypal_order_id IS NOT NULL AND next_check_at<=now()
 AND state IN('created','pending','completed') AND (state<>'created' OR created_at>now()-interval '7 days')
 AND ($2::text[] IS NULL OR user_id=ANY($2)) ORDER BY next_check_at,id LIMIT $1`,[limit,userIds])).rows:[];
 for(const order of orders){const client=await db.connect();try{await client.query('BEGIN');await reconcileOrder(client,order.id,{capture:commerceReadiness().paymentsEnabled,gateway});await client.query('COMMIT');}catch{
  await client.query('ROLLBACK');await client.query("UPDATE centenario_orders SET attempts=attempts+1,next_check_at=now()+interval '15 minutes' WHERE id=$1",[order.id]);
 }finally{client.release();}}
 const refunds=gateway?(await db.query("SELECT r.id,r.order_id FROM centenario_refunds r JOIN centenario_orders o ON o.id=r.order_id WHERE r.state IN('pending','requested') AND r.next_check_at<=now() AND ($2::text[] IS NULL OR o.user_id=ANY($2)) ORDER BY r.next_check_at LIMIT $1",[limit,userIds])).rows:[];
 for(const item of refunds){const client=await db.connect();try{
  await client.query('BEGIN');const order=(await client.query('SELECT * FROM centenario_orders WHERE id=$1 FOR UPDATE',[item.order_id])).rows[0];
  const refund=(await client.query("SELECT * FROM centenario_refunds WHERE id=$1 AND state IN('pending','requested') FOR UPDATE",[item.id])).rows[0];
  if(refund){let providerId=refund.paypal_refund_id;
   if(!providerId){const remote=await gateway.request('/v2/payments/captures/'+encodeURIComponent(order.capture_id)+'/refund','POST',{amount:{currency_code:'MXN',value:(refund.amount_minor/100).toFixed(2)},note_to_payer:order.environment==='sandbox'?'Devolución sandbox de centenarios':'Devolución de centenarios Clikiss'},refund.request_key);if(typeof remote.id!=='string'||!/^[a-z0-9]{5,64}$/i.test(remote.id))throw Error('INVALID_REFUND');providerId=remote.id;await client.query("UPDATE centenario_refunds SET paypal_refund_id=$2,state='pending' WHERE id=$1",[refund.id,providerId]);}
   await syncRefund(client,refund.order_id,providerId,{gateway});await client.query("UPDATE centenario_refunds SET next_check_at=now()+interval '5 minutes' WHERE id=$1",[refund.id]);
  }
  await client.query('COMMIT');
 }catch{await client.query('ROLLBACK');await client.query("UPDATE centenario_refunds SET attempts=attempts+1,next_check_at=now()+interval '15 minutes' WHERE id=$1",[item.id]);}finally{client.release();}}
 const expired=(await db.query('SELECT DISTINCT user_id FROM wallet_lots WHERE remaining>0 AND expires_at<=now() AND ($2::text[] IS NULL OR user_id=ANY($2)) LIMIT $1',[limit,userIds])).rows;
 const disputes=gateway?(await db.query("SELECT d.dispute_id FROM centenario_disputes d JOIN centenario_orders o ON o.id=d.order_id WHERE d.status<>'RESOLVED' AND ($2::text[] IS NULL OR o.user_id=ANY($2)) ORDER BY d.updated_at LIMIT $1",[limit,userIds])).rows:[];
 for(const row of disputes){const client=await db.connect();try{await client.query('BEGIN');await syncDispute(client,row.dispute_id,{gateway});await client.query('COMMIT');}catch{await client.query('ROLLBACK');}finally{client.release();}}
 for(const row of expired){const client=await db.connect();try{await client.query('BEGIN');await lockWallet(client,row.user_id);await settleExpiry(client,row.user_id);await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
 const benefits=(await db.query('SELECT DISTINCT user_id FROM wallet_entitlements WHERE expires_at<=now() AND expiry_notified_at IS NULL AND ($2::text[] IS NULL OR user_id=ANY($2)) LIMIT $1',[limit,userIds])).rows;
 for(const row of benefits){const client=await db.connect();try{
  await client.query('BEGIN');await lockWallet(client,row.user_id);
  const ended=(await client.query('UPDATE wallet_entitlements SET expiry_notified_at=now() WHERE user_id=$1 AND expires_at<=now() AND expiry_notified_at IS NULL RETURNING benefit,expires_at',[row.user_id])).rows;
  for(const item of ended)await moderationNotice(client,row.user_id,{eventKey:`benefit-ended:${row.user_id}:${item.benefit}:${item.expires_at.toISOString()}`,kind:'wallet',title:'Terminó la vigencia de un beneficio',body:`Su beneficio ${item.benefit} terminó. No se realizó una renovación ni un cobro automático.`,link:'/?section=wallet'});
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
 await processRewards(db,limit,userIds);return orders.length;
}
