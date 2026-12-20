import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {ADULT_POLICY_VERSION} from '../shared/adult-consent.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),id=randomUUID(),password='QA-'+randomUUID()+'!';
const sdk=`customElements.define('paypal-button',class extends HTMLElement{connectedCallback(){this.style.cssText='display:block;padding:14px;background:#ffc439;color:#142c8e;border-radius:10px;text-align:center;font:bold 16px Arial';this.textContent='PayPal';}});window.paypal={createInstance:async()=>({findEligibleMethods:async()=>({isEligible:()=>true}),createCardFieldsOneTimePaymentSession:()=>({createCardFieldsComponent:({placeholder,style})=>{const frame=document.createElement('iframe');frame.title=placeholder;frame.srcdoc='<style>html,body{height:100%;margin:0;background:#151218}input{box-sizing:border-box;width:100%;height:100%;padding:'+style.input.padding+';border:0;background:#151218;color:#eee5ec;font:16px Arial;outline:none}</style><input placeholder="'+placeholder+'">';return frame;},submit:async()=>({state:'failed'})}),createPayPalOneTimePaymentSession:()=>({start:async()=>{}})})};`;
let browser,mutations=0;
try{
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'QA Wallet Design\',$2,true,now(),now())',[id,id+'@example.test']);
 await db.query("INSERT INTO profiles(user_id,name,gem,published,birth_date) VALUES($1,'QA Wallet Design','ruby',true,'1990-01-01')",[id]);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,await hashPassword(password)]);
 await mkdir('.data/qa/wallet-design',{recursive:true});browser=await chromium.launch({channel:'msedge',headless:true});
 for(const [name,width,initialGem,nextGem,nextName] of [['desktop',1440,'Rubí','emerald','Esmeralda'],['mobile',390,'Esmeralda','ruby','Rubí']]){
  const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce'});let frozen=false,available=0;
  let signed;for(let attempt=0;attempt<6;attempt++){signed=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email:id+'@example.test',password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);
  assert.equal((await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:ADULT_POLICY_VERSION}})).status(),200);
  await context.route('https://www.sandbox.paypal.com/web-sdk/v6/core',route=>route.fulfill({contentType:'application/javascript',body:sdk}));
  await context.route('**/api/v1/wallet*',async route=>{
   if(route.request().method()==='GET'){const response=await route.fetch(),data=await response.json();await route.fulfill({response,json:{...data,paymentsEnabled:true,wallet:{...data.wallet,total:available,purchased:available,spendable:available,frozen}}});return;}
   const action=route.request().postDataJSON()?.action;if(action==='initialize'){await route.fulfill({json:{clientId:'qa-ui-only',environment:'sandbox'}});return;}
   mutations++;await route.fulfill({status:400,json:{message:'No payment mutations expected in this UI test.'}});
  });
  const page=await context.newPage();await page.goto(origin+'/?wallet=return');
  const panel=page.locator('.centenario-wallet'),checkout=panel.locator('.paypal-customer-checkout');
  await checkout.getByRole('heading',{name:'Añadir centenarios',exact:true}).waitFor();await checkout.locator('.paypal-card-field iframe').nth(2).waitFor();
  assert((await checkout.boundingBox()).width<=560.5,'The payment form must have a compact maximum width.');
  assert.equal(await checkout.getByRole('radio').count(),4);
  await checkout.getByRole('radio',{name:/^200 centenarios/}).check();await checkout.locator('.paypal-order-total').getByText('$100.00 MXN',{exact:true}).waitFor();
  assert.equal(await checkout.locator('.paypal-card-field').first().evaluate(element=>getComputedStyle(element).overflow),'visible','The field wrapper must not clip card input corners or focus indicators.');
  assert((await checkout.locator('.paypal-card-field').first().boundingBox()).height>=56);
  await checkout.screenshot({path:'.data/qa/wallet-design/checkout-'+name+'.png'});
  const plus=panel.getByRole('button',{name:'Elegir Plus',exact:true});assert.equal(await plus.isEnabled(),true,'A user without balance must be able to discover the requirements.');await plus.click();
  const dialog=page.getByRole('dialog',{name:'Plus',exact:true});await dialog.getByText('Le faltan 180 centenarios',{exact:true}).waitFor();assert.equal(await dialog.getByRole('button',{name:'Confirmar compra',exact:true}).count(),0);assert.equal(mutations,0);
  await dialog.screenshot({path:'.data/qa/wallet-design/requirements-'+name+'.png'});
  await dialog.getByRole('button',{name:'Comprar centenarios',exact:true}).click();await dialog.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.id==='wallet-checkout');
  await panel.getByRole('button',{name:'Elegir VIP por membresía',exact:true}).click();const vip=page.getByRole('dialog',{name:'VIP por membresía',exact:true});await vip.getByText('Le faltan 1,000 centenarios',{exact:true}).waitFor();await vip.getByText('Verifique su identidad',{exact:true}).waitFor();await vip.getByRole('button',{name:'Ir a verificar',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.id==='identity-title');
  const gem=page.locator('.gem-preference');await gem.getByRole('heading',{name:initialGem,exact:true}).waitFor();await gem.screenshot({path:'.data/qa/wallet-design/gem-'+name+'.png'});
  await gem.getByRole('button',{name:'Cambiar gema',exact:true}).click();const selector=page.getByRole('dialog',{name:'Elija su gema actual',exact:true});await selector.locator('.gem-dialog-current').getByText(initialGem,{exact:true}).waitFor();await selector.locator('input[value="'+nextGem+'"]').check();await selector.getByRole('button',{name:'Guardar gema',exact:true}).click();await selector.waitFor({state:'hidden'});await gem.getByRole('heading',{name:nextName,exact:true}).waitFor();
  if(name==='desktop')await page.locator('.sidebar-gem-choice .gem-badge').getByText(nextName,{exact:true}).waitFor();
  available=20;await page.evaluate(()=>window.dispatchEvent(new Event('clikiss-wallet-updated')));await plus.click();const remaining=page.getByRole('dialog',{name:'Plus',exact:true});await remaining.getByText('Le faltan 160 centenarios',{exact:true}).waitFor();await remaining.getByRole('button',{name:'Cancelar',exact:true}).click();
  frozen=true;await page.evaluate(()=>window.dispatchEvent(new Event('clikiss-wallet-updated')));await panel.getByText(/Su cartera está en revisión/).waitFor();await plus.click();const blocked=page.getByRole('dialog',{name:'Plus',exact:true});await blocked.getByText('Su cartera está en revisión. Contacte con soporte antes de comprar.',{exact:true}).waitFor();assert.equal(await blocked.getByRole('button',{name:'Confirmar compra',exact:true}).count(),0);await blocked.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'The wallet and gem controls must fit the viewport.');assert.equal(mutations,0,'Explaining requirements must not create an order, charge or purchase.');await context.close();
 }
 console.log('PASS: desktop/mobile visible compact checkout, selectable packages and totals, unclipped field containers, exact balance deficit, verification/frozen-wallet explanations without payment mutations, current-gem presentation and real gem changes. PayPal SDK and payment availability mocked locally; no external payment.');
}finally{await browser?.close();await db.query('DELETE FROM audit_events WHERE actor_id=$1',[id]);await db.query('DELETE FROM rate_limits WHERE actor_id=$1',[id]);await db.query('DELETE FROM "user" WHERE id=$1',[id]);await db.end();}
