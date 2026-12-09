import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),id=randomUUID(),email=`seed-view-${id}@example.test`,password=`QA!${id}`,browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const total=Number((await db.query('SELECT count(*) AS n FROM test_accounts WHERE is_seed_account(user_id)')).rows[0].n);assert(total>0,'Import fixtures before running this read-only view test.');
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'QA seed view\',$2,true,now(),now())',[id,email]);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,await hashPassword(password)]);
 await db.query("INSERT INTO staff_roles VALUES($1,'admin')",[id]);
 const context=await browser.newContext({viewport:{width:1440,height:1000}});assert.equal((await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}})).status(),200);
 assert.equal((await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}})).status(),200);
 const rows=await (await context.request.get(origin+'/api/v1/admin/identity-review?state=seed')).json();assert.equal(rows.length,Math.min(25,total));assert(rows.every(row=>row.seed_fixture&&row.verified));
 const page=await context.newPage();await page.goto(origin+'/admin?section=identity-review');await page.getByRole('button',{name:'Ver cuentas de prueba',exact:true}).click();const table=page.getByRole('table');await table.getByText('Verificada para pruebas',{exact:true}).first().waitFor();assert.equal(await table.getByRole('button',{name:'Revisar identificación',exact:true}).count(),0);assert.equal(await page.getByRole('combobox',{name:'Estado de las identificaciones'}).inputValue(),'seed');
 if(total>25){await page.getByRole('button',{name:'Siguiente',exact:true}).click();await page.getByText('Página 2',{exact:true}).waitFor();await table.getByText('Verificada para pruebas',{exact:true}).first().waitFor();}
 await mkdir('.data/qa/seed-identities',{recursive:true});await page.screenshot({path:'.data/qa/seed-identities/identity-seed.png',fullPage:true});await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(Number((await db.query('SELECT count(*) AS n FROM test_accounts WHERE is_seed_account(user_id)')).rows[0].n),total);
 console.log('PASS: seed identity list, verified fixture labels, read-only rows without fake documents, pagination, mobile layout and unchanged imported accounts.');
}finally{await browser.close();await db.query('DELETE FROM audit_events WHERE actor_id=$1',[id]);await db.query('DELETE FROM "user" WHERE id=$1',[id]);await db.end();}
