export class PayPalSandboxError extends Error{
 constructor(code,message='PayPal no pudo completar la operación de pago. Intente nuevamente.',status=503){super(message);this.code=code;this.status=status;}
}
import {commerceEnvironment} from './commerce-environment.mjs';
export function paypalCredentials(env=process.env){
 const environment=commerceEnvironment(env);
 if(!env.PAYPAL_CLIENT_ID?.trim()||!env.PAYPAL_CLIENT_SECRET?.trim())throw new PayPalSandboxError('PAYPAL_NOT_CONFIGURED','Configure las credenciales de PayPal en el servidor.');
 return {clientId:env.PAYPAL_CLIENT_ID.trim(),secret:env.PAYPAL_CLIENT_SECRET.trim(),environment};
}
export function sandboxCredentials(env=process.env){
 if((env.PAYPAL_ENVIRONMENT??'sandbox')!=='sandbox')throw new PayPalSandboxError('SANDBOX_ONLY','Esta etapa solo permite pagos de prueba en PayPal sandbox.');
 if(!env.PAYPAL_CLIENT_ID?.trim()||!env.PAYPAL_CLIENT_SECRET?.trim())throw new PayPalSandboxError('PAYPAL_NOT_CONFIGURED','Configure las credenciales sandbox en el servidor para iniciar la prueba.');
 return {clientId:env.PAYPAL_CLIENT_ID.trim(),secret:env.PAYPAL_CLIENT_SECRET.trim()};
}
function moneyMinor(value){if(typeof value!=='string'||!/^\d+\.\d{2}$/.test(value))return NaN;const [whole,fraction]=value.split('.');return Number(whole)*100+Number(fraction);}
export function validateSandboxCapture(result,order){
 if(result?.id!==order.paypal_order_id||result.purchase_units?.length!==1)throw new PayPalSandboxError('PAYPAL_ORDER_MISMATCH');
 const unit=result.purchase_units[0],captures=unit.payments?.captures;
 if(unit.custom_id!==order.id||unit.reference_id!==order.id||!Array.isArray(captures)||captures.length!==1)throw new PayPalSandboxError('PAYPAL_ORDER_MISMATCH');
 const capture=captures[0];
 if(capture.amount?.currency_code!==order.currency||moneyMinor(capture.amount?.value)!==order.amount_minor||typeof capture.id!=='string'||!/^[A-Z0-9]{5,64}$/i.test(capture.id))throw new PayPalSandboxError('PAYPAL_AMOUNT_MISMATCH');
 if(capture.status==='COMPLETED'&&result.status==='COMPLETED')return {state:'completed',captureId:capture.id};
 if(capture.status==='PENDING')return {state:'pending',captureId:capture.id};
 if(['DECLINED','DENIED','FAILED'].includes(capture.status))return {state:'declined',captureId:capture.id};
 throw new PayPalSandboxError('PAYPAL_CAPTURE_NOT_CONFIRMED','El pago todavía no tiene una captura confirmada.');
}

export class PayPalRestClient{
 constructor({env=process.env,fetcher=fetch}={}){this.credentials=paypalCredentials(env);this.fetcher=fetcher;this.api=this.credentials.environment==='live'?'https://api-m.paypal.com':'https://api-m.sandbox.paypal.com';}
 async token(browser=false){
  const body=new URLSearchParams({grant_type:'client_credentials',response_type:browser?'client_token':'token',...(browser?{intent:'sdk_init'}:{})});
  const result=await this.call('/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(this.credentials.clientId+':'+this.credentials.secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:body.toString()});
  if(typeof result.access_token!=='string')throw new PayPalSandboxError('PAYPAL_AUTH_FAILED');
  return result.access_token;
 }
 async call(path,options){
  let response;try{response=await this.fetcher(this.api+path,{...options,signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'});}catch{throw new PayPalSandboxError('PAYPAL_UNAVAILABLE');}
  let result;try{result=await response.json();}catch{throw new PayPalSandboxError('PAYPAL_INVALID_RESPONSE');}
  if(!response.ok){if(path==='/v1/oauth2/token'&&response.status===401)throw new PayPalSandboxError('PAYPAL_AUTH_FAILED','PayPal no aceptó las credenciales. Compruebe que Client ID y Secret pertenezcan a la misma aplicación del entorno configurado.');const issue=result.details?.[0]?.issue;if(issue==='ORDER_ALREADY_CAPTURED')throw new PayPalSandboxError('ORDER_ALREADY_CAPTURED');if(['INSTRUMENT_DECLINED','CARD_EXPIRED','TRANSACTION_REFUSED'].includes(issue))throw new PayPalSandboxError('PAYPAL_PAYMENT_DECLINED','La tarjeta fue rechazada. Revise sus datos o utilice otra tarjeta.',422);throw new PayPalSandboxError('PAYPAL_REQUEST_FAILED');}
  return result;
 }
 async request(path,method='GET',body,requestId){
  const token=await this.token();return this.call(path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(requestId?{'PayPal-Request-Id':requestId}:{}),'Prefer':'return=representation'},...(body?{body:JSON.stringify(body)}:{})});
 }
 async requestRaw(path,method,body){
  const token=await this.token();return this.call(path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body});
 }
 async create(order){
  return this.request('/v2/checkout/orders','POST',{intent:'CAPTURE',purchase_units:[{reference_id:order.id,custom_id:order.id,description:this.credentials.environment==='sandbox'?`Prueba de ${order.centenarios} centenarios; no abona saldo real`:`Paquete de ${order.centenarios} centenarios Clikiss`,amount:{currency_code:order.currency,value:(order.amount_minor/100).toFixed(2)}}]},order.create_request_id);
 }
 async capture(order){
  let result;
  if(order.state==='pending')result=await this.request('/v2/checkout/orders/'+encodeURIComponent(order.paypal_order_id));
  else try{result=await this.request('/v2/checkout/orders/'+encodeURIComponent(order.paypal_order_id)+'/capture','POST',{},order.capture_request_id);}catch(error){if(error.code!=='ORDER_ALREADY_CAPTURED')throw error;result=await this.request('/v2/checkout/orders/'+encodeURIComponent(order.paypal_order_id));}
  return validateSandboxCapture(result,order);
 }
}
export class PayPalSandboxClient extends PayPalRestClient{
 constructor(options={}){sandboxCredentials(options.env??process.env);super(options);}
}
