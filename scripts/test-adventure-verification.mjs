import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {spawn,execFile} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
import {sealIdentity} from '../shared/identity-vault.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
if(!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local database only.');
// A temporary key stays inside the test process and its isolated server.
process.env.IDENTITY_ENCRYPTION_KEY ||= randomBytes(32).toString('base64');
// Private SMTP sink: registration never sends test mail through real SMTP.
let delivered=0;
const smtp=createServer(socket=>{
 socket.setEncoding('utf8');socket.write('220 QA local SMTP\r\n');let buffer='',data=false;
 socket.on('error',()=>{});socket.on('data',chunk=>{buffer+=chunk;let end;while((end=buffer.indexOf('\r\n'))>=0){const line=buffer.slice(0,end);buffer=buffer.slice(end+2);if(data){if(line==='.'){data=false;delivered++;socket.write('250 Stored locally\r\n');}continue;}if(/^EHLO|^HELO/.test(line))socket.write('250-QA\r\n250 PIPELINING\r\n');else if(line==='DATA'){data=true;socket.write('354 Send message\r\n');}else if(line==='QUIT')socket.end('221 Bye\r\n');else socket.write('250 OK\r\n');}});
});
await new Promise(resolve=>smtp.listen(0,'127.0.0.1',resolve));
const probe=createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const origin=`http://127.0.0.1:${port}`,db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],emails=[],keys=[],tag=randomUUID(),password=`Adventure-${tag}!`,hash=await hashPassword(password);
const originalTsconfig=await readFile('tsconfig.json','utf8');
let serverLog='';
function launchServer(){
 const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',String(port)],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_ENV:'development',CLIKISS_QA_BUILD:'true',APP_URL:origin,NEXT_TELEMETRY_DISABLED:'1',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_USER:'',SMTP_PASSWORD:'',SMTP_SECURE:'false',MAIL_FROM:'Clikiss <qa@localhost>',PAYPAL_CLIENT_ID:'',PAYPAL_CLIENT_SECRET:''}});
 for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{serverLog=(serverLog+chunk.toString()).slice(-30000);});
 return child;
}
let server=launchServer();
let browser;
const state=async context=>{const response=await context.request.get(origin+'/api/v1/adventure');assert.equal(response.status(),200,await response.text());return response.json();};
const mutate=(context,path,data)=>context.request.post(origin+'/api/v1/'+path,{headers:{Origin:origin},data});
async function login(context,email){for(let i=0;i<6;i++){const response=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}});if(response.status()!==429){assert.equal(response.status(),200,await response.text());return;}await new Promise(resolve=>setTimeout(resolve,11000));}throw Error('Sign-in rate limit did not clear.');}
try{
 let ready=false,healthySince=0,nudgeRetried=false;
 for(let i=0;i<120;i++){
  if(server.exitCode!==null){
   if(!nudgeRetried&&serverLog.includes('This command stopped to show the upgrade recommendation.')){nudgeRetried=true;healthySince=0;server=launchServer();}
   else throw Error('Isolated QA server exited before it was stable.');
  }
  try{if((await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1500)})).ok){if(!healthySince)healthySince=Date.now();if(Date.now()-healthySince>=3000){ready=true;break;}}else healthySince=0;}catch{healthySince=0;}
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 assert(ready,'Isolated QA server did not start.');
 browser=await chromium.launch({channel:'msedge',headless:true});await mkdir('.data/qa/adventure',{recursive:true});
 const users=[];
 for(const requested of [true,false]){
  const context=await browser.newContext({viewport:{width:requested?1440:390,height:1000}}),page=await context.newPage(),email=`adventure-${requested}-${tag}@example.test`;emails.push(email);
  await page.goto(origin);await page.getByRole('button',{name:'Crear cuenta',exact:true}).click();const dialog=page.getByRole('dialog');
  await dialog.getByRole('radio').first().waitFor();assert.equal(await dialog.getByRole('radio').count(),6);assert.equal(await dialog.locator('input[type=radio]:checked').count(),0);
  await dialog.getByRole('radio',{name:requested?/Ojo de tigre/:/Rub\u00ed/}).check();
  assert.equal(await dialog.locator('input[type=radio]:checked').inputValue(),requested?'tiger-eye':'ruby');
  await dialog.locator('.gem-selector').screenshot({path:`.data/qa/adventure/gems-${requested?'desktop':'mobile'}.png`});
  await dialog.getByLabel('Tu nombre',{exact:true}).fill('QA Aventura');await dialog.getByLabel('Correo electrónico',{exact:true}).fill(email);await dialog.getByLabel('Contraseña',{exact:true}).fill(password);await dialog.getByLabel('Confirmar contraseña',{exact:true}).fill(password);await dialog.getByRole('checkbox',{name:'Confirmo que tengo 18 años o más.'}).check();
  await dialog.screenshot({path:`.data/qa/adventure/register-${requested?'desktop':'mobile'}.png`});
  const signup=page.waitForResponse(response=>response.url().endsWith('/api/auth/sign-up/email')&&response.request().method()==='POST');await dialog.getByRole('button',{name:'Crear mi cuenta',exact:true}).click();const registered=await signup.catch(async error=>{await dialog.screenshot({path:'.data/qa/adventure/signup-failure.png'});throw new Error(error.message+' | '+await dialog.innerText());});assert.equal(registered.status(),200,await registered.text());assert.equal(registered.request().postDataJSON().adventureOnRegistration,requested);
  const row=(await db.query('SELECT id,"adventureOnRegistration" AS requested FROM "user" WHERE email=$1',[email])).rows[0];assert(row);ids.push(row.id);assert.equal(row.requested,requested);
  // Email confirmation is separate from identity; do not click external links.
  await db.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1',[row.id]);await login(context,email);
  assert.equal((await mutate(context,'adult-consent',{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'})).status(),200);
  assert.deepEqual(await state(context),{requested,available:false,verified:false});
  await db.query('UPDATE profiles SET synthetic=true WHERE user_id=$1',[row.id]);
  await page.goto(origin+'/?verification=return');await page.locator('.app-splash').waitFor({state:'hidden'});const preference=page.locator('.gem-preference');await preference.waitFor();await preference.getByRole('button',{name:'Cambiar gema'}).waitFor();
  if(requested){await preference.getByText(/Pendiente de verificaci/).waitFor();await preference.getByRole('button',{name:'Ir a verificar',exact:true}).click();await page.waitForFunction(()=>document.activeElement?.id==='identity-title');}
  assert.equal(await preference.getByRole('switch').count(),0);
  await page.locator('.profile-form').getByRole('button',{name:'Guardar cambios',exact:true}).click();await page.getByText('Tu perfil y preferencias quedaron guardados.',{exact:true}).waitFor();assert.equal((await state(context)).requested,requested,'Saving basic profile must preserve pending intent.');
  await preference.getByRole('button',{name:'Cambiar gema'}).click();const gemDialog=page.getByRole('dialog',{name:'Elija su gema actual'});await gemDialog.waitFor();assert(await gemDialog.evaluate(element=>element.matches(':modal')));assert.equal(await gemDialog.getByRole('radio').count(),6);
  await gemDialog.getByRole('radio',{name:/Esmeralda/}).check();await gemDialog.screenshot({path:'.data/qa/adventure/modal-'+(requested?'desktop':'mobile')+'.png'});await gemDialog.getByRole('button',{name:'Cancelar',exact:true}).click();await gemDialog.waitFor({state:'hidden'});assert.equal((await (await context.request.get(origin+'/api/v1/gems')).json()).gem,requested?'tiger-eye':'ruby');
  await preference.getByRole('button',{name:'Cambiar gema'}).click();await gemDialog.waitFor();await page.keyboard.press('Escape');await gemDialog.waitFor({state:'hidden'});
  await page.goto(origin);await page.locator('.app-splash').waitFor({state:'hidden'});const quick=page.locator('.gem-quick-access');await quick.waitFor();await quick.click();await gemDialog.waitFor();assert.equal(await gemDialog.locator('input:checked').inputValue(),requested?'tiger-eye':'ruby');
  if(!requested){await page.route('**/api/v1/gems',async route=>{if(route.request().method()==='PUT')await route.fulfill({status:503,json:{message:'QA temporary failure'}});else await route.continue();});await gemDialog.getByRole('button',{name:'Guardar gema'}).click();await gemDialog.getByRole('alert').waitFor();assert(await gemDialog.isVisible());await page.unroute('**/api/v1/gems');}
  await gemDialog.getByRole('button',{name:'Guardar gema'}).click();await gemDialog.waitFor({state:'hidden'});assert.equal(await page.locator('.gem-quick-access .gem-badge').innerText(),requested?'Ojo de tigre':'Rub\u00ed');
  await page.goto(origin+'/?verification=return');await preference.getByRole('button',{name:'Cambiar gema'}).waitFor();
  await preference.screenshot({path:`.data/qa/adventure/profile-${requested?'desktop':'mobile'}.png`});users.push({id:row.id,context,page,preference,requested});
 }
 const adminId=randomUUID(),adminEmail=`adventure-reviewer-${tag}@example.test`;ids.push(adminId);emails.push(adminEmail);
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[adminId,'QA reviewer',adminEmail]);await db.query('INSERT INTO profiles(user_id,name) VALUES($1,$2)',[adminId,'QA reviewer']);await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),adminId,hash]);await db.query("INSERT INTO staff_roles VALUES($1,'admin')",[adminId]);const reviewer=await browser.newContext();await login(reviewer,adminEmail);
 assert.equal((await mutate(users[1].context,'messages/'+users[0].id,{id:randomUUID(),text:'QA before approval'})).status(),403);
 for(const user of users){
  const submission=randomUUID();user.submission=submission;const details=sealIdentity(Buffer.from(JSON.stringify({birthDate:'1990-01-01',legalName:'QA Synthetic Identity',captureProtocol:'guided-video-v1'})),`${user.id}:${submission}:details`);
  await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,details_encrypted,document_type) VALUES($1,$2,'pending','QA',now()+interval '1 day',$3,'passport')",[submission,user.id,details]);
  for(const [slot,mime] of [['front','image/webp'],['selfie','video/mp4']]){const key=`qa/adventure/${submission}/${slot}`;keys.push(key);await db.query('INSERT INTO identity_documents(submission_id,slot,object_key,bytes,mime) VALUES($1,$2,$3,1,$4)',[submission,slot,key,mime]);}
  await db.query("INSERT INTO identity_verifications(user_id,session_id,environment,status,provider) VALUES($1,$2,'live','pending','manual')",[user.id,submission]);
  const response=await mutate(reviewer,'admin/identity-review',{id:submission,revision:0,decision:'approved',reason:'QA synthetic identity reviewed',birthDate:'1990-01-01',expiresOn:'2035-12-31',noExpiry:false,checks:{documentReadable:true,documentGenuine:true,faceMatches:true,motionMatches:true,adultConfirmed:true}});assert.equal(response.status(),200,await response.text());
  assert.deepEqual(await state(user.context),{requested:user.requested,available:user.requested,verified:true});
 }
 const [yes,no]=users;
 await yes.page.evaluate(()=>window.dispatchEvent(new CustomEvent('conecta-chat-event',{detail:{type:'notification'}})));await yes.preference.getByText(/Disponible en Aventura/).waitFor({timeout:20000});
 for(const person of [yes,no]){const response=await reviewer.request.get(origin+'/api/v1/profiles/'+person.id);assert.equal(response.status(),200);assert.equal((await response.json()).adventureAvailable,person.requested,'Direct public profile availability must match the verified opt-in, independently of directory ranking and its 100-profile limit.');}
 assert.equal((await mutate(no.context,'messages/'+yes.id,{id:randomUUID(),text:'QA after approval'})).status(),200);
 await no.preference.getByRole('button',{name:'Cambiar gema'}).click();await no.page.getByRole('dialog',{name:'Elija su gema actual'}).getByRole('radio',{name:/Ojo de tigre/}).check();await no.page.getByRole('dialog',{name:'Elija su gema actual'}).getByRole('button',{name:'Guardar gema'}).click();await no.page.getByRole('dialog',{name:'Elija su gema actual'}).waitFor({state:'hidden'});await no.preference.getByText(/Disponible en Aventura/).waitFor();assert.equal((await state(no.context)).available,true);
 await no.preference.getByRole('button',{name:'Cambiar gema'}).click();await no.page.getByRole('dialog',{name:'Elija su gema actual'}).getByRole('radio',{name:/Rub\u00ed/}).check();await no.page.getByRole('dialog',{name:'Elija su gema actual'}).getByRole('button',{name:'Guardar gema'}).click();await no.preference.getByRole('button',{name:'Cambiar gema'}).waitFor();assert.equal((await state(no.context)).available,false);
 assert.equal((await (await no.context.request.get(origin+'/api/v1/gems')).json()).gem,'ruby');

 await db.query("UPDATE identity_verifications SET valid_until=now()-interval '1 minute' WHERE user_id=$1",[yes.id]);assert.deepEqual(await state(yes.context),{requested:true,available:false,verified:false});
 await db.query("UPDATE identity_verifications SET valid_until=now()+interval '1 month' WHERE user_id=$1",[yes.id]);assert.equal((await state(yes.context)).available,true);
 const revoked=await mutate(reviewer,'admin/identity-review',{id:yes.submission,revision:1,decision:'revoked',reason:'QA verification withdrawn for regression'});assert.equal(revoked.status(),200,await revoked.text());assert.deepEqual(await state(yes.context),{requested:true,available:false,verified:false});assert.equal((await mutate(reviewer,'messages/'+yes.id,{id:randomUUID(),text:'QA revoked identity'})).status(),403);
 const gemResult=await reviewer.request.get(origin+'/api/v1/profiles?gem=ruby');assert.equal(gemResult.status(),200);const rubyPeople=await gemResult.json();assert(rubyPeople.every(person=>person.gem==='ruby'));assert(rubyPeople.some(person=>person.id===no.id));
 // Match before LIMIT, and apply the same filter to location searches and blocked profiles.
 const bulk=Array.from({length:105},()=>randomUUID());ids.push(...bulk);
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") SELECT id,\'QA Gem directory\',id||\'@example.test\',true,now(),now() FROM unnest($1::text[]) id',[bulk]);
 await db.query("INSERT INTO profiles(user_id,name,gem,synthetic,published,created_at) SELECT id,'QA Gem directory','quartz',true,true,now()+interval '1 minute' FROM unnest($1::text[]) id",[bulk]);
 const bounded=await (await reviewer.request.get(origin+'/api/v1/profiles?gem=ruby')).json();assert(bounded.some(person=>person.id===no.id),'Gem filtering must run before the directory limit.');assert(bounded.every(person=>person.gem==='ruby'));
 await db.query('UPDATE profiles SET latitude=19.43,longitude=-99.13,radar_visible=true WHERE user_id=$1',[no.id]);
 const nearbyPath='/api/v1/nearby?lat=19.43&lng=-99.13&radius=20&mode=connections&gem=ruby';
 assert((await (await reviewer.request.get(origin+nearbyPath)).json()).some(person=>person.id===no.id));
 await db.query('INSERT INTO user_blocks(user_id,target_id) VALUES($1,$2)',[adminId,no.id]);
 assert(!(await (await reviewer.request.get(origin+nearbyPath)).json()).some(person=>person.id===no.id));
 assert(!(await (await reviewer.request.get(origin+'/api/v1/profiles?gem=ruby')).json()).some(person=>person.id===no.id));
 await db.query('DELETE FROM user_blocks WHERE user_id=$1 AND target_id=$2',[adminId,no.id]);
 assert.equal((await reviewer.request.get(origin+'/api/v1/profiles?gem=invalid')).status(),400);
 assert.equal((await no.context.request.put(origin+'/api/v1/gems',{headers:{Origin:origin},data:{gem:'invalid'}})).status(),400);
 assert.equal((await no.context.request.put(origin+'/api/v1/gems',{headers:{Origin:'https://invalid.example'},data:{gem:'diamond'}})).status(),403);
 assert.equal((await no.context.request.put(origin+'/api/v1/preferences',{headers:{Origin:origin},data:{minAge:18,maxAge:99,gender:'Todos',location:'',gem:'ruby'}})).status(),200);
 assert.equal((await (await no.context.request.get(origin+'/api/v1/me')).json()).prefs.gem,'ruby');
 assert.equal((await no.context.request.get(origin+'/api/v1/admin/payment-preparation')).status(),403);
 const prep=await reviewer.request.get(origin+'/api/v1/admin/payment-preparation');assert.equal(prep.status(),200);const preparation=await prep.json();assert.equal(preparation.checkoutAvailable,false);assert.equal(preparation.packages.length,4);assert.equal(preparation.packages[3].amountMinor,50000);assert(!('clientSecret' in preparation));
 const settingsPage=await reviewer.newPage();await settingsPage.goto(origin+'/admin?section=settings');await settingsPage.getByRole('heading',{name:'Preparación de pagos'}).waitFor();await settingsPage.getByRole('heading',{name:'Paquetes de centenarios'}).waitFor();await settingsPage.locator('section').filter({has:settingsPage.getByRole('heading',{name:'Preparación de pagos'})}).last().screenshot({path:'.data/qa/adventure/paypal-preparation.png'});
 for(const u of users){assert.equal(await u.page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);}
 const unauthenticated=await browser.newContext();assert.equal((await unauthenticated.request.put(origin+'/api/v1/gems',{headers:{Origin:origin},data:{gem:'ruby'}})).status(),401);
assert.equal((await unauthenticated.request.put(origin+'/api/v1/adventure',{headers:{Origin:origin},data:{requested:true}})).status(),401);
 console.log(`PASS: six-gem registration and private SMTP (${delivered} messages); saved pending intent; basic profile preservation; human approval auto-activation only for opt-in; live badge; gem switching deactivation/activation, server discovery filter, saved preferences, PayPal admin preparation and authorization; discovery and direct-chat authorization; expiration/revocation; desktop/mobile.`);
 if(process.env.GEM_AUTH_REGRESSION==='true')await new Promise((resolve,reject)=>execFile(process.execPath,['scripts/test-auth-validation.mjs'],{windowsHide:true,timeout:180000,env:{...process.env,APP_URL:origin}},(error,stdout,stderr)=>{if(error)reject(new Error(stdout+stderr));else{process.stdout.write(stdout);resolve();}}));
}finally{
 await mkdir('.data/qa/adventure',{recursive:true});await writeFile('.data/qa/adventure/server.log',serverLog);
 if(browser)await browser.close();
 const created=(await db.query('SELECT id FROM "user" WHERE email=ANY($1::text[])',[emails])).rows.map(row=>row.id);ids.push(...created);
 await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[]) OR target_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.query('DELETE FROM media_deletions WHERE object_key=ANY($1::text[])',[keys]);await db.end();
 if(server.exitCode===null){if(process.platform==='win32')await new Promise((resolve,reject)=>execFile('taskkill',['/pid',String(server.pid),'/t','/f'],{windowsHide:true,timeout:10000},error=>{
  if(!error||server.exitCode!==null)return resolve();
  try{process.kill(server.pid,0);}catch(probeError){if(probeError.code==='ESRCH')return resolve();}
  reject(new Error(`No se pudo cerrar el servidor temporal ${server.pid}; requiere permiso para administrar sus procesos.`));
 }));else server.kill('SIGTERM');}
 smtp.closeAllConnections?.();await new Promise(resolve=>smtp.close(resolve));
 await writeFile('tsconfig.json',originalTsconfig);
}
