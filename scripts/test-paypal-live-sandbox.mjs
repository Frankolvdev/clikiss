// Explicit PayPal SANDBOX integration. --wallet credits only the isolated test wallet and refunds the fictitious payment.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {sandboxCredentials,PayPalSandboxClient} from '../shared/paypal-sandbox.mjs';
import {syncRefund} from '../shared/centenario-payments.mjs';
import {localStage2Server} from './local-stage2-server.mjs';

nextEnv.loadEnvConfig(process.cwd(),true);
sandboxCredentials();
assert(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname),'Local database only.');
assert(!process.env.QA_PAYPAL_ORIGIN,'This test must reach PayPal sandbox directly.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),id=randomUUID(),email=id+'@example.test',password='Sandbox-'+randomUUID()+'!';
const walletMode=process.argv.includes('--wallet'),endpoint=walletMode?'wallet':'admin/paypal-sandbox';
let qa,browser;
const result={authentication:false,orderCreated:false,cardFields:false,walletButton:false,captureState:null,credited:false};
try{
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[id,'QA PayPal sandbox',email]);
 await db.query('INSERT INTO profiles(user_id,name) VALUES($1,$2)',[id,'QA PayPal sandbox']);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,await hashPassword(password)]);
 if(!walletMode)await db.query("INSERT INTO staff_roles(user_id,role) VALUES($1,'admin')",[id]);
 qa=await localStage2Server({SMTP_HOST:'127.0.0.1',SMTP_PORT:'1025',SMTP_USER:'',SMTP_PASSWORD:''});
 browser=await chromium.launch({channel:'msedge',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1100}});
 const post=(path,data)=>context.request.post(qa.origin+'/api/'+path,{headers:{Origin:qa.origin},data});
 const login=await post('auth/sign-in/email',{email,password});assert.equal(login.status(),200);
 assert.equal((await post('v1/adult-consent',{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'})).status(),200);
 const init=await post('v1/'+endpoint,{action:'initialize'});assert.equal(init.status(),200);result.authentication=true;
 const order=await post('v1/'+endpoint,{action:'create',packageId:'centenarios-100',requestKey:randomUUID()});assert.equal(order.status(),200,await order.text());result.orderCreated=true;
 const page=await context.newPage();await page.goto(qa.origin+(walletMode?'/?wallet=return':'/admin?section=settings'));
 if(walletMode)await page.getByRole('button',{name:'Recargar saldo de prueba',exact:true}).click();
 const checkout=page.locator('.paypal-sandbox-test');await checkout.getByRole('heading',{name:walletMode?'Añadir centenarios':'Probar Expanded Checkout'}).waitFor();
 await checkout.getByRole('button',{name:'Pagar con tarjeta de prueba'}).waitFor({state:'visible',timeout:60000}).catch(async()=>{throw Error('Card fields unavailable: '+await checkout.innerText());});
 const fields=checkout.locator('.paypal-card-field');
 for(let index=0;index<3;index++)await fields.nth(index).frameLocator('iframe').locator('input').first().waitFor({timeout:30000});
 result.cardFields=true;result.walletButton=await checkout.locator('paypal-button').count()>0;
 await mkdir('.data/qa/paypal-sandbox',{recursive:true});await checkout.screenshot({path:'.data/qa/paypal-sandbox/checkout-empty.png'});
 // Static Visa supplied in PayPal's public sandbox testing documentation.
 await fields.nth(0).frameLocator('iframe').locator('input').first().fill('4012888888881881');
 await fields.nth(1).frameLocator('iframe').locator('input').first().fill('12/30');
 await fields.nth(2).frameLocator('iframe').locator('input').first().fill('123');
 await checkout.getByLabel('Código postal de facturación').fill('01000');
 const captured=page.waitForResponse(response=>response.url().endsWith('/api/v1/'+endpoint)&&response.request().postDataJSON()?.action==='capture',{timeout:90000});
 await checkout.getByRole('button',{name:'Pagar con tarjeta de prueba'}).click();
 const response=await captured;assert.equal(response.status(),200,await response.text());
 const capture=await response.json();assert.equal(capture.sandbox,true);assert.equal(capture.credited,walletMode);assert.equal(capture.state,'completed');
 result.captureState=capture.state;result.credited=capture.credited;
 await checkout.getByText(walletMode?'Pago sandbox confirmado. Los centenarios de prueba ya están en su cartera.':'Pago sandbox capturado correctamente. No se abona saldo real en esta etapa.',{exact:true}).waitFor();
 if(walletMode){
  const row=(await db.query('SELECT * FROM centenario_orders WHERE user_id=$1 AND capture_id=$2',[id,capture.captureId])).rows[0];assert(row);
  const repeated=await post('v1/wallet',{action:'capture',orderId:row.paypal_order_id});assert.equal(repeated.status(),200);
  assert.equal((await (await context.request.get(qa.origin+'/api/v1/wallet')).json()).wallet.purchased,100);
  const gateway=new PayPalSandboxClient(),refund=await gateway.request('/v2/payments/captures/'+encodeURIComponent(row.capture_id)+'/refund','POST',{amount:{currency_code:'MXN',value:'50.00'},note_to_payer:'Prueba de devolución sandbox'},randomUUID());
  const client=await db.connect();try{await client.query('BEGIN');const state=await syncRefund(client,row.id,refund.id,{gateway});assert.equal(state.state,'completed');await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  const wallet=(await (await context.request.get(qa.origin+'/api/v1/wallet')).json()).wallet;assert.equal(wallet.purchased,0);assert.equal(wallet.debt,0);result.refundState='completed';result.walletBalanceAfterRefund=0;
 }
 console.log(JSON.stringify(result));
}finally{
 try{if(browser)await browser.close();}finally{
  try{
   await db.query('DELETE FROM audit_events WHERE actor_id=$1 OR target_id=$1',[id]);
   await db.query('DELETE FROM "user" WHERE id=$1',[id]);
  }finally{
   try{await db.end();}finally{
    try{if(qa)await qa.stop();}finally{
     await mkdir('.data/qa/paypal-sandbox',{recursive:true});
     await writeFile('.data/qa/paypal-sandbox/result.json',JSON.stringify(result,null,2));
    }
   }
  }
 }
}
