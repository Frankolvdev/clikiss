import {randomUUID} from 'node:crypto';
import {PayPalRestClient,validateSandboxCapture} from './paypal-sandbox.mjs';
import {CommerceError} from './commerce-catalog.mjs';
import {creditWallet,lockWallet,settleExpiry} from './centenario-wallet.mjs';
import {moderationNotice} from './commerce-notifications.mjs';

export async function reconcileOrder(client,orderId,{capture=false,gateway=new PayPalRestClient()}={}){
 const order=(await client.query('SELECT * FROM centenario_orders WHERE id=$1 FOR UPDATE',[orderId])).rows[0];
 if(!order?.paypal_order_id)throw new CommerceError('ORDER_NOT_FOUND','Orden no disponible.',404);
 if(gateway.credentials?.environment&&gateway.credentials.environment!==order.environment)throw new CommerceError('PAYPAL_ENVIRONMENT_MISMATCH','La orden pertenece a otro entorno de pago.',409);
 if(['refunded','reversed'].includes(order.state))return {state:order.state,sandbox:order.environment==='sandbox',credited:!!order.credited_at};
 let remote=await gateway.request('/v2/checkout/orders/'+encodeURIComponent(order.paypal_order_id));
 if(capture&&remote.status==='APPROVED'&&!remote.purchase_units?.[0]?.payments?.captures?.length){
  await gateway.capture(order);remote=await gateway.request('/v2/checkout/orders/'+encodeURIComponent(order.paypal_order_id));
 }
 const hasCapture=remote.purchase_units?.[0]?.payments?.captures?.length;
 if(!hasCapture){const state=remote.status==='VOIDED'?'declined':order.state;await client.query("UPDATE centenario_orders SET state=$2,next_check_at=now()+interval '5 minutes',attempts=attempts+1 WHERE id=$1",[order.id,state]);return {state,sandbox:order.environment==='sandbox',credited:!!order.credited_at};}
 const payment=remote.purchase_units[0].payments.captures[0];
 if(['REFUNDED','PARTIALLY_REFUNDED'].includes(payment.status)){
  const original=structuredClone(remote);original.status='COMPLETED';original.purchase_units[0].payments.captures[0].status='COMPLETED';
  const checked=validateSandboxCapture(original,order);
  await client.query('UPDATE centenario_orders SET capture_id=$2 WHERE id=$1',[order.id,checked.captureId]);
  const refunds=remote.purchase_units[0].payments.refunds??[];
  if(!order.credited_at&&refunds.length){
   await creditWallet(client,order.user_id,{key:'paypal-order:'+order.id,amount:order.centenarios,source:'purchased',description:`Paquete${order.environment==='sandbox'?' de prueba':''} conciliado con devolución`,reference:order.id});
   await client.query('UPDATE centenario_orders SET credited_at=now(),capture_id=$2 WHERE id=$1',[order.id,checked.captureId]);
  }
  for(const refund of refunds)if(typeof refund.id==='string')await syncRefund(client,order.id,refund.id,{gateway});
  if(payment.status==='REFUNDED')await applyOrderReversal(client,order.id,order.centenarios,'Devolución completa confirmada por PayPal');
  const current=(await client.query(`UPDATE centenario_orders SET next_check_at=now()+interval '24 hours',updated_at=now(),
   state=CASE WHEN state IN ('refunded','reversed') THEN state WHEN $2 THEN 'refunded' WHEN credited_at IS NOT NULL THEN 'completed' ELSE state END
   WHERE id=$1 RETURNING state,credited_at`,[order.id,payment.status==='REFUNDED'])).rows[0];
  return {state:current.state,sandbox:order.environment==='sandbox',credited:!!current.credited_at};
 }
 const checked=validateSandboxCapture(remote,order);
 await client.query("UPDATE centenario_orders SET state=$2,capture_id=$3,next_check_at=now()+CASE WHEN $2='pending' THEN interval '5 minutes' ELSE interval '24 hours' END,updated_at=now() WHERE id=$1",[order.id,checked.state,checked.captureId]);
 if(checked.state==='completed'){
  await creditWallet(client,order.user_id,{key:'paypal-order:'+order.id,amount:order.centenarios,source:'purchased',description:`Paquete de ${order.centenarios} centenarios${order.environment==='sandbox'?' de prueba':''}`,reference:order.id});
  await client.query('UPDATE centenario_orders SET credited_at=COALESCE(credited_at,now()) WHERE id=$1',[order.id]);
 }
 return {...checked,sandbox:order.environment==='sandbox',credited:checked.state==='completed'||!!order.credited_at};
}
function minor(amount){if(amount?.currency_code!=='MXN'||typeof amount.value!=='string'||!/^\d+\.\d{2}$/.test(amount.value))throw new CommerceError('REFUND_MISMATCH','La devolución no coincide con la moneda esperada.',409);const [whole,cents]=amount.value.split('.');return Number(whole)*100+Number(cents);}
export async function applyOrderReversal(client,orderId,units,reason){
 const order=(await client.query('SELECT * FROM centenario_orders WHERE id=$1 FOR UPDATE',[orderId])).rows[0];
 if(!order?.credited_at)return;
 const delta=Math.min(order.centenarios,units)-order.refunded_units;if(delta<=0)return;
 await lockWallet(client,order.user_id);await settleExpiry(client,order.user_id);
 const lots=(await client.query("SELECT * FROM wallet_lots WHERE user_id=$1 AND source='purchased' AND remaining>0 ORDER BY (event_key=$2) DESC,created_at,id FOR UPDATE",[order.user_id,'paypal-order:'+order.id])).rows;
 let debt=delta;
 for(const lot of lots){if(!debt)break;const remove=Math.min(lot.remaining,debt);await client.query('UPDATE wallet_lots SET remaining=remaining-$2 WHERE id=$1',[lot.id,remove]);debt-=remove;}
 if(debt)await client.query('UPDATE wallets SET debt=debt+$2 WHERE user_id=$1',[order.user_id,debt]);
 await client.query('INSERT INTO wallet_movements(id,user_id,event_key,kind,amount,description,reference) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),order.user_id,`paypal-reversal:${order.id}:${units}`,'reversal',-delta,reason,order.id]);
 await client.query("UPDATE centenario_orders SET refunded_units=$2,state=CASE WHEN $2>=centenarios THEN 'refunded' ELSE state END,updated_at=now() WHERE id=$1",[order.id,Math.min(order.centenarios,units)]);
 await moderationNotice(client,order.user_id,{eventKey:`paypal-reversal:${order.id}:${units}`,kind:'wallet',title:`Saldo${order.environment==='sandbox'?' de prueba':''} ajustado por devolución`,body:`Se retiraron ${delta} centenarios${order.environment==='sandbox'?' sandbox':''}.${debt?' Los centenarios ya usados dejan un saldo pendiente y suspenden los beneficios hasta compensarlo.':''}`,link:'/?section=wallet'});
}
export async function syncRefund(client,orderId,refundId,{gateway=new PayPalRestClient(),actorId=/** @type {string|null} */(null),reason='Devolución confirmada por PayPal'}={}){
 const order=(await client.query('SELECT * FROM centenario_orders WHERE id=$1 FOR UPDATE',[orderId])).rows[0];
 if(!order?.capture_id)throw new CommerceError('ORDER_NOT_FOUND','Captura no disponible.',404);
 if(gateway.credentials?.environment&&gateway.credentials.environment!==order.environment)throw new CommerceError('PAYPAL_ENVIRONMENT_MISMATCH','La devolución pertenece a otro entorno de pago.',409);
 const refund=await gateway.request('/v2/payments/refunds/'+encodeURIComponent(refundId));
 const parent=refund.links?.find(link=>link.rel==='up')?.href;
 if(refund.id!==refundId||!parent||new URL(parent).pathname!=='/v2/payments/captures/'+order.capture_id)throw new CommerceError('REFUND_MISMATCH','La devolución no corresponde a esta captura.',409);
 const amount=minor(refund.amount);if(amount<=0||amount>order.amount_minor)throw new CommerceError('REFUND_MISMATCH','Importe de devolución inválido.',409);
 const state=refund.status==='COMPLETED'?'completed':refund.status==='PENDING'?'pending':'failed';
 await client.query(`INSERT INTO centenario_refunds(id,order_id,paypal_refund_id,request_key,amount_minor,state,reason,actor_id)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(paypal_refund_id) DO UPDATE SET state=EXCLUDED.state`,[randomUUID(),order.id,refund.id,randomUUID(),amount,state,reason,actorId]);
 if(state==='completed'){
  const total=(await client.query("SELECT COALESCE(sum(amount_minor),0)::int AS n FROM centenario_refunds WHERE order_id=$1 AND state='completed'",[order.id])).rows[0].n;
  if(total>order.amount_minor)throw new CommerceError('REFUND_MISMATCH','Las devoluciones exceden el importe capturado.',409);
  await applyOrderReversal(client,order.id,Math.floor(total*order.centenarios/order.amount_minor),reason);
 }
 return {state};
}
export async function verifyPaypalWebhook(request,event,gateway=new PayPalRestClient(),rawEvent=/** @type {string|null} */(null)){
 const webhookId=process.env.PAYPAL_WEBHOOK_ID?.trim();if(!webhookId)throw new CommerceError('WEBHOOK_NOT_CONFIGURED','Webhook de PayPal pendiente de configurar.',503);
 const fields={auth_algo:'paypal-auth-algo',cert_url:'paypal-cert-url',transmission_id:'paypal-transmission-id',transmission_sig:'paypal-transmission-sig',transmission_time:'paypal-transmission-time'},payload={webhook_id:webhookId,webhook_event:event};
 for(const [field,header] of Object.entries(fields)){const value=request.headers.get(header);if(!value||value.length>4096)throw new CommerceError('INVALID_WEBHOOK','Firma de webhook incompleta.',400);payload[field]=value;}
 let certificate;try{certificate=new URL(payload.cert_url);}catch{throw new CommerceError('INVALID_WEBHOOK','Certificado inválido.',400);}
 if(certificate.protocol!=='https:'||!['api.paypal.com','api.sandbox.paypal.com','api-m.sandbox.paypal.com'].includes(certificate.hostname)||!certificate.pathname.startsWith('/v1/notifications/certs/'))throw new CommerceError('INVALID_WEBHOOK','Certificado inválido.',400);
 let result;
 if(rawEvent!==null){
  const {webhook_event:ignored,...headers}=payload;void ignored;
  const body=JSON.stringify(headers).slice(0,-1)+',"webhook_event":'+rawEvent+'}';
  result=await gateway.requestRaw('/v1/notifications/verify-webhook-signature','POST',body);
 }else result=await gateway.request('/v1/notifications/verify-webhook-signature','POST',payload);
 if(result.verification_status!=='SUCCESS')throw new CommerceError('INVALID_WEBHOOK','Firma de webhook inválida.',400);
}

export async function syncDispute(client,disputeId,{gateway=new PayPalRestClient()}={}){
 const dispute=await gateway.request('/v1/customer/disputes/'+encodeURIComponent(disputeId));
 if(dispute.dispute_id!==disputeId)throw new CommerceError('DISPUTE_MISMATCH','Disputa no disponible.',409);
 const captures=(dispute.disputed_transactions??[]).map(item=>item.seller_transaction_id).filter(Boolean);
 const orders=(await client.query('SELECT id FROM centenario_orders WHERE capture_id=ANY($1::text[]) ORDER BY id FOR UPDATE',[captures])).rows;
 for(const order of orders){
  let status=dispute.status;
  if(status==='RESOLVED'&&!['RESOLVED_SELLER_FAVOUR','CANCELED_BY_BUYER','DENIED'].includes(dispute.dispute_outcome?.outcome_code)){
   await reconcileOrder(client,order.id,{gateway});
   const current=(await client.query('SELECT state FROM centenario_orders WHERE id=$1',[order.id])).rows[0];
   if(current.state!=='refunded')status='RESOLVED_AWAITING_SETTLEMENT';
  }
  await client.query('INSERT INTO centenario_disputes(dispute_id,order_id,status) VALUES($1,$2,$3) ON CONFLICT(dispute_id) DO UPDATE SET status=EXCLUDED.status,updated_at=now()',[disputeId,order.id,status]);
 }
}
