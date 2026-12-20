import {commerceEnvironment,commerceReadiness} from '../shared/commerce-environment.mjs';
import {webhookConfigurationHash} from '../shared/commerce-evidence.mjs';
import 'server-only';
import {z} from 'zod';
import {commerceDatabase as database} from './commerce-db';
import {HttpError,json} from './http';
import {CommerceError} from '../shared/commerce-catalog.mjs';
import {PayPalRestClient,PayPalSandboxError} from '../shared/paypal-sandbox.mjs';
import {verifyPaypalWebhook,reconcileOrder,syncRefund,applyOrderReversal,syncDispute} from '../shared/centenario-payments.mjs';

export async function commerceWebhook(request:Request){
 try{
  commerceEnvironment();
  if(!request.body||Number(request.headers.get('content-length'))>64000)throw new HttpError(413,'Evento demasiado grande o vacío.');
  const reader=request.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>64000){await reader.cancel();throw new HttpError(413,'Evento demasiado grande.');}chunks.push(part.value);}
  const rawEvent=Buffer.concat(chunks).toString('utf8');let parsed:unknown;
  try{parsed=JSON.parse(rawEvent);}catch{throw new HttpError(400,'Evento JSON inválido.');}
  const event=z.object({id:z.string().min(1).max(128),event_type:z.string().max(100),resource:z.record(z.string(),z.unknown())}).passthrough().parse(parsed);
  const gateway=new PayPalRestClient();await verifyPaypalWebhook(request,event,gateway,rawEvent);
  const client=await database().connect();
  try{
   await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,384624))',[event.id]);
   if((await client.query('SELECT 1 FROM centenario_webhooks WHERE event_id=$1',[event.id])).rowCount){await client.query('COMMIT');return json({ok:true,duplicate:true});}
   const resource=event.resource as {id?:string;supplementary_data?:{related_ids?:{order_id?:string}};links?:{rel:string;href:string}[];dispute_id?:string};
   const resourceId=String(resource.id??resource.dispute_id??'').slice(0,128);
   let order=(await client.query('SELECT id,capture_id FROM centenario_orders WHERE paypal_order_id=$1 OR capture_id=$2',[resource.supplementary_data?.related_ids?.order_id??resourceId,resourceId])).rows[0];
   if(event.event_type==='PAYMENT.CAPTURE.REFUNDED'){
    const refund=await gateway.request('/v2/payments/refunds/'+encodeURIComponent(resourceId));
    const parent=refund.links?.find((link:{rel:string})=>link.rel==='up')?.href;
    const captureId=parent?new URL(parent).pathname.split('/').at(-1):null;
    order=(await client.query('SELECT id,capture_id FROM centenario_orders WHERE capture_id=$1',[captureId])).rows[0];
    if(!order&&captureId){const capture=await gateway.request('/v2/payments/captures/'+encodeURIComponent(captureId));const paypalOrder=capture.supplementary_data?.related_ids?.order_id;order=(await client.query('SELECT id,capture_id FROM centenario_orders WHERE paypal_order_id=$1',[paypalOrder??null])).rows[0];if(order)await reconcileOrder(client,order.id,{gateway});}
    if(order)await syncRefund(client,order.id,resourceId,{gateway});
   }else if(event.event_type==='PAYMENT.CAPTURE.REVERSED'&&order){
    const remote=await gateway.request('/v2/payments/captures/'+encodeURIComponent(order.capture_id));
    if(!['REFUNDED','REVERSED'].includes(remote.status))throw new HttpError(409,'La reversión todavía no está confirmada.');
    const row=(await client.query('SELECT centenarios FROM centenario_orders WHERE id=$1',[order.id])).rows[0];await applyOrderReversal(client,order.id,row.centenarios,'Reversión de PayPal');
   }else if(event.event_type.startsWith('CUSTOMER.DISPUTE.')){
    const disputeId=String(resource.dispute_id??resource.id??'');if(!/^[a-z0-9-]{1,128}$/i.test(disputeId))throw new HttpError(400,'Disputa inválida.');
    await syncDispute(client,disputeId,{gateway});
   }else if(order&&['PAYMENT.CAPTURE.COMPLETED','PAYMENT.CAPTURE.PENDING','PAYMENT.CAPTURE.DENIED','CHECKOUT.ORDER.APPROVED'].includes(event.event_type))await reconcileOrder(client,order.id,{capture:event.event_type==='CHECKOUT.ORDER.APPROVED'&&commerceReadiness().paymentsEnabled,gateway});
   await client.query('INSERT INTO centenario_webhooks(event_id,event_type,resource_id) VALUES($1,$2,$3)',[event.id,event.event_type,resourceId]);
   await client.query('UPDATE commerce_launch_checks SET webhook_verified_at=now(),webhook_config_hash=$1,updated_at=now() WHERE id',[webhookConfigurationHash()]);
   await client.query('COMMIT');return json({ok:true});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }catch(error){if(error instanceof CommerceError||error instanceof PayPalSandboxError)throw new HttpError(error.status,error.message,error.code);throw error;}
}
