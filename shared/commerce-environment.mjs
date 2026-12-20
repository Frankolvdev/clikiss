export const COMMERCE_TERMS_VERSION='commerce-2026-12-17-v1';
export function commerceEnvironment(env=process.env){const value=env.PAYPAL_ENVIRONMENT??'sandbox';if(!['sandbox','live'].includes(value))throw Error('INVALID_PAYPAL_ENVIRONMENT');return value;}
export function commerceSchema(env=process.env){return commerceEnvironment(env)==='live'?'commerce_live':'public';}
export function commerceReadiness(env=process.env){
 const environment=commerceEnvironment(env),live=environment==='live';
 const missing=[];
 for(const name of ['PAYPAL_CLIENT_ID','PAYPAL_CLIENT_SECRET'])if(!env[name]?.trim())missing.push(name);
 if(live){
  if(!env.PAYPAL_WEBHOOK_ID?.trim())missing.push('PAYPAL_WEBHOOK_ID');
  if(env.COMMERCE_PAYMENTS_ENABLED!=='true')missing.push('COMMERCE_PAYMENTS_ENABLED');
  if(env.COMMERCE_TERMS_VERSION!==COMMERCE_TERMS_VERSION)missing.push('COMMERCE_TERMS_VERSION');
  if(!/^https:\/\//.test(env.APP_URL??''))missing.push('APP_URL_HTTPS');
 }
 return {environment,paymentsEnabled:missing.length===0,missing,termsVersion:COMMERCE_TERMS_VERSION,schema:commerceSchema(env)};
}
export function assertCommercePayments(env=process.env){const state=commerceReadiness(env);if(!state.paymentsEnabled){const error=new Error('Los pagos todavía no están habilitados. Puede consultar su cartera y beneficios.');error.code='PAYMENTS_DISABLED';error.status=503;throw error;}return state;}
