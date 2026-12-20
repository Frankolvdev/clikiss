// Explicitly preloaded only by the isolated stage-2 test process. Never imported by the app.
if(process.env.QA_PAYPAL_ORIGIN){
 const target=new URL(process.env.QA_PAYPAL_ORIGIN);
 if(target.hostname!=='127.0.0.1'||target.protocol!=='http:')throw Error('QA PayPal must be a local fixture.');
 const original=globalThis.fetch;
 globalThis.fetch=(input,options)=>{
  if(typeof input==='string'&&input.startsWith('https://api-m.sandbox.paypal.com/'))return original(new URL(input.slice('https://api-m.sandbox.paypal.com'.length),target),options);
  return original(input,options);
 };
}
