import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import nextEnv from '@next/env';

nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw Error('Local services only.');
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext(),page=await context.newPage();
let releaseFirst,requests=0;
const held=new Promise(resolve=>{releaseFirst=resolve;});
try{
 await page.route('**/api/v1/auth-options',async route=>{
  const first=++requests===1;if(first)await held;
  await route.fulfill({json:{requireEmailVerification:!first,providers:{google:!first}}});
 });
 await page.goto(origin);await page.getByRole('button',{name:'Crear cuenta',exact:true}).click();
 const provider=page.getByRole('button',{name:'Continuar con Google',exact:true});
 await page.waitForFunction(()=>[...document.querySelectorAll('.account-providers button')].some(button=>button.textContent.includes('Google')&&!button.disabled));
 const oldResponse=page.waitForResponse(async response=>response.url().endsWith('/api/v1/auth-options')&&(await response.json()).providers.google===false);
 releaseFirst();await oldResponse;await page.waitForTimeout(150);
 assert.equal(await provider.isEnabled(),true,'An old configuration response must not replace newer options.');
 const idle=requests;await page.waitForTimeout(32000);assert.equal(requests,idle,'Registration options must not poll while idle.');
 const refreshed=page.waitForResponse(response=>response.url().endsWith('/api/v1/auth-options'));
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await refreshed;
 assert.equal(await provider.isEnabled(),true);assert(requests>idle);
 console.log('PASS: stale configuration responses ignored, registration options have no idle polling and refresh on focus.');
}finally{releaseFirst?.();await page.unrouteAll({behavior:'wait'});await browser.close();}
