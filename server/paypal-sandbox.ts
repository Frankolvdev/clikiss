import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json} from './http';
import {PayPalSandboxClient,PayPalSandboxError,sandboxCredentials} from '../shared/paypal-sandbox.mjs';
import {CENTENARIO_PACKAGES} from '../shared/centenario-packages';
import {allowRequest} from './access';

export async function paypalSandbox(request:Request,userId:string,role:string){
 if(!['superadmin','admin'].includes(role))throw new HttpError(403,'Solo administración puede realizar pruebas de pagos.');
 const db=database();
 if(request.method==='GET')return json({orders:(await db.query('SELECT id,package_id,centenarios,amount_minor,currency,state,paypal_order_id,capture_id,created_at FROM paypal_sandbox_orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20',[userId])).rows});
 const value=await body(request,z.discriminatedUnion('action',[
  z.object({action:z.literal('initialize')}),
  z.object({action:z.literal('create'),packageId:z.string().max(80),requestKey:z.uuid()}),
  z.object({action:z.literal('capture'),orderId:z.string().regex(/^[A-Z0-9]{5,64}$/i)}),
 ]));
 if(!await allowRequest('paypal-sandbox',userId,20))throw new HttpError(429,'Espere un momento antes de realizar otra prueba.');
 try{
  const credentials=sandboxCredentials();
  const gateway=new PayPalSandboxClient();
  if(value.action==='initialize'){await gateway.token();return json({clientId:credentials.clientId,sdkUrl:'https://www.sandbox.paypal.com/web-sdk/v6/core',currency:'MXN',environment:'sandbox'});}
  if(value.action==='create'){
   const pack=CENTENARIO_PACKAGES.find(item=>item.id===value.packageId);
   if(!pack)throw new HttpError(400,'Paquete no disponible.');
   await db.query(`INSERT INTO paypal_sandbox_orders(id,user_id,request_key,package_id,centenarios,amount_minor,currency,create_request_id,capture_request_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(user_id,request_key) DO NOTHING`,[crypto.randomUUID(),userId,value.requestKey,pack.id,pack.centenarios,pack.amountMinor,pack.currency,crypto.randomUUID(),crypto.randomUUID()]);
  }
  const client=await db.connect();
  try{
   await client.query('BEGIN');
   const staff=(await client.query('SELECT s.role,u."emailVerified",u."twoFactorEnabled",p.suspended_at FROM staff_roles s JOIN "user" u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE s.user_id=$1 FOR SHARE OF s,u',[userId])).rows[0];
   if(!staff||!['superadmin','admin'].includes(staff.role)||!staff.emailVerified||staff.suspended_at||(process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'&&!staff.twoFactorEnabled))throw new HttpError(403,'Sus permisos cambiaron. Actualice el panel.');
   const row=(await client.query(value.action==='create'?'SELECT * FROM paypal_sandbox_orders WHERE user_id=$1 AND request_key=$2 FOR UPDATE':'SELECT * FROM paypal_sandbox_orders WHERE user_id=$1 AND paypal_order_id=$2 FOR UPDATE',[userId,value.action==='create'?value.requestKey:value.orderId])).rows[0];
   if(!row)throw new HttpError(404,'Orden de prueba no disponible.');
   if(value.action==='create'){
    if(row.package_id!==value.packageId)throw new HttpError(409,'Esta solicitud ya corresponde a otro paquete.');
    if(row.paypal_order_id){await client.query('COMMIT');return json({orderId:row.paypal_order_id,state:row.state});}
    const order=await gateway.create(row);
    if(typeof order.id!=='string'||!/^[A-Z0-9]{5,64}$/i.test(order.id))throw new PayPalSandboxError('PAYPAL_INVALID_RESPONSE');
    await client.query("UPDATE paypal_sandbox_orders SET paypal_order_id=$2,state='created',updated_at=now() WHERE id=$1",[row.id,order.id]);
    await client.query('COMMIT');return json({orderId:order.id,state:'created'});
   }
   if(row.state==='completed'){await client.query('COMMIT');return json({state:'completed',captureId:row.capture_id,sandbox:true,credited:false});}
   const capture=await gateway.capture(row);
   await client.query('UPDATE paypal_sandbox_orders SET state=$2,capture_id=$3,updated_at=now() WHERE id=$1',[row.id,capture.state,capture.captureId]);
   await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[userId,'paypal.sandbox-capture',row.id,JSON.stringify({state:capture.state,currency:row.currency,amountMinor:row.amount_minor})]);
   await client.query('COMMIT');return json({...capture,sandbox:true,credited:false});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 }catch(error){if(error instanceof PayPalSandboxError)throw new HttpError(error.status,error.message,error.code);if(!(error instanceof HttpError))console.error('PayPal sandbox operation failed',{code:(error as {code?:string}).code??'UNKNOWN'});throw error;}
}
