import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PayPalSandboxClient,validateSandboxCapture,sandboxCredentials} from '../shared/paypal-sandbox.mjs';

const row={id:'local-order-id',paypal_order_id:'ORDER12345',centenarios:100,amount_minor:5000,currency:'MXN',create_request_id:'create-id',capture_request_id:'capture-id',state:'created'};
const result=(status='COMPLETED')=>({id:row.paypal_order_id,status:'COMPLETED',purchase_units:[{reference_id:row.id,custom_id:row.id,payments:{captures:[{id:'CAPTURE12345',status,amount:{currency_code:'MXN',value:'50.00'}}]}}]});
test('Sandbox guard cannot send money through live endpoints or missing credentials',()=>{
 assert.throws(()=>sandboxCredentials({PAYPAL_ENVIRONMENT:'live',PAYPAL_CLIENT_ID:'x',PAYPAL_CLIENT_SECRET:'y'}),{code:'SANDBOX_ONLY'});
 assert.throws(()=>sandboxCredentials({}),{code:'PAYPAL_NOT_CONFIGURED'});
});
test('Capture validation requires the correct order, local reference, currency, exact amount and complete capture',()=>{
 assert.deepEqual(validateSandboxCapture(result(),row),{state:'completed',captureId:'CAPTURE12345'});
 assert.equal(validateSandboxCapture(result('PENDING'),row).state,'pending');
 assert.equal(validateSandboxCapture(result('DECLINED'),row).state,'declined');
 for(const alter of [r=>r.id='OTHER12345',r=>r.purchase_units[0].custom_id='other',r=>r.purchase_units[0].payments.captures[0].amount.currency_code='USD',r=>r.purchase_units[0].payments.captures[0].amount.value='49.99',r=>r.purchase_units[0].payments.captures[0].amount.value='50.000',r=>r.purchase_units[0].payments.captures.push(r.purchase_units[0].payments.captures[0])]){
  const value=result();alter(value);assert.throws(()=>validateSandboxCapture(value,row));
 }
 assert.throws(()=>validateSandboxCapture(result('UNKNOWN'),row));
});
test('Orders use server prices, sandbox hostname and stable idempotency keys; duplicate capture is reconciled',async()=>{
 const calls=[];
 const client=new PayPalSandboxClient({env:{PAYPAL_ENVIRONMENT:'sandbox',PAYPAL_CLIENT_ID:'qa-client',PAYPAL_CLIENT_SECRET:'qa-secret'},fetcher:async(url,options)=>{
  calls.push({url,options});
  if(url.endsWith('/token'))return Response.json({access_token:'server-only-token'});
  if(url.endsWith('/capture'))return Response.json({details:[{issue:'ORDER_ALREADY_CAPTURED'}]},{status:422});
  if(options.method==='GET')return Response.json(result());
  return Response.json({id:row.paypal_order_id});
 }});
 await client.create(row);const create=calls.find(call=>call.url.endsWith('/orders'));
 assert.equal(create.options.headers['PayPal-Request-Id'],row.create_request_id);
 const payload=JSON.parse(create.options.body);assert.equal(payload.purchase_units[0].amount.value,'50.00');assert.equal(payload.purchase_units[0].custom_id,row.id);
 assert.equal((await client.capture(row)).state,'completed');
 assert.equal(calls.find(call=>call.url.endsWith('/capture')).options.headers['PayPal-Request-Id'],row.capture_request_id);
 assert(calls.every(call=>call.url.startsWith('https://api-m.sandbox.paypal.com/')));
});
test('Provider errors do not expose payer details or secret response contents',async()=>{
 const client=new PayPalSandboxClient({env:{PAYPAL_CLIENT_ID:'qa',PAYPAL_CLIENT_SECRET:'secret'},fetcher:async()=>Response.json({message:'PRIVATE_PAYER_DATA',details:[{issue:'UNKNOWN'}]},{status:400})});
 await assert.rejects(client.token(),error=>!error.message.includes('PRIVATE_PAYER_DATA'));
});
