import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {Pool} from 'pg';
import {chromium} from 'playwright';
import {hashPassword} from 'better-auth/crypto';
import nextEnv from '@next/env';
import {processTestBatch} from '../shared/test-accounts.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),actor=randomUUID(),batch=randomUUID(),tag=randomUUID(),email=`admin-experience-${tag}@example.test`,password=`QA!${tag}`,label='QA deletion '+tag,ids=[];
const before=(await db.query('SELECT user_id FROM profiles WHERE NOT synthetic ORDER BY user_id')).rows;
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();let lock;
try{
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'QA admin\',$2,true,now(),now())',[actor,email]);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),actor,await hashPassword(password)]);
 await db.query("INSERT INTO staff_roles(user_id,role) VALUES($1,'admin')",[actor]);
 await db.query("INSERT INTO test_batches(id,creator_id,label,requested,publications,created,status) VALUES($1,$2,$3,25,0,25,'ready')",[batch,actor,label]);
 for(let i=0;i<25;i++){const id=randomUUID();ids.push(id);await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'QA fixture\',$2,true,now(),now())',[id,`deletion-${i}-${tag}@example.test`]);await db.query("INSERT INTO profiles(user_id,name,birth_date,synthetic) VALUES($1,'QA fixture','1990-01-01',true)",[id]);await db.query("INSERT INTO test_accounts(user_id,batch_id,position,catalog_key,credential_cipher) VALUES($1,$2,$3,$4,'fixture')",[id,batch,i,'qa-'+i]);}
 const response=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}});assert.equal(response.status(),200);
 assert.equal((await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}})).status(),200);
 await context.route('**/api/v1/admin/**',async route=>{await new Promise(resolve=>setTimeout(resolve,350));await route.continue();});
 await page.goto(origin+'/admin');await page.getByRole('heading',{name:'Resumen',exact:true}).waitFor();
 await page.getByRole('button',{name:'Auditoría',exact:true}).click();await page.locator('.admin-activity.is-busy').waitFor();await page.getByRole('table').waitFor();
 for(const section of ['Usuarios','Reportes','Publicaciones','Verificación de identidad','Revisión de textos']){await page.getByRole('button',{name:section,exact:true}).click();await page.getByRole('heading',{name:section,exact:true}).waitFor();await page.getByRole('table').first().waitFor();}
 await page.getByRole('button',{name:'Revisión de archivos',exact:true}).click();await page.getByRole('heading',{name:'Revisión de archivos',exact:true}).waitFor();await page.locator('.admin-activity.is-busy').waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Configuración',exact:true}).click();await page.getByRole('switch').waitFor();
 await page.getByRole('button',{name:'Cuentas de prueba',exact:true}).click();await page.getByRole('row').filter({hasText:label}).waitFor();
 assert.equal(await page.locator('details.test-library').getAttribute('open'),null);
 const filter=page.getByRole('textbox',{name:'Filtrar Lotes de prueba en esta página'});await filter.fill(tag);assert.equal(await page.getByRole('table').locator('tbody tr').count(),1);await filter.fill('');
 // Keep the worker out while observing durable queued progress; process a single
 // chunk through the same connection (advisory locks are reentrant per session).
 lock=await db.connect();await lock.query('SELECT pg_advisory_lock(73190215)');
 const row=page.getByRole('row').filter({hasText:label});await row.getByRole('button',{name:'Eliminar lote',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Eliminar este lote'});await dialog.waitFor();
 const accepted=page.waitForResponse(r=>r.url().endsWith('/api/v1/admin/test-users')&&r.request().method()==='POST');await dialog.getByRole('button',{name:'Eliminar',exact:true}).click();await dialog.locator('.admin-loading').waitFor();assert.equal((await accepted).status(),202);await dialog.waitFor({state:'hidden'});await row.getByRole('button',{name:/Ver detalles/}).click();await page.locator('.admin-row-details').getByText('Eliminando cuentas',{exact:true}).waitFor();
 assert.equal((await db.query('SELECT deletion_total FROM test_batches WHERE id=$1',[batch])).rows[0].deletion_total,25);
 const isolatedClient={query:lock.query.bind(lock),release(){}};await processTestBatch({connect:async()=>isolatedClient},{creationEnabled:false});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM test_accounts WHERE batch_id=$1',[batch])).rows[0].n,5);
 await row.getByText('20 de 25 eliminadas',{exact:true}).waitFor({timeout:15000});await mkdir('.data/qa/admin-experience',{recursive:true});await page.screenshot({path:'.data/qa/admin-experience/deletion-progress.png',fullPage:true});
 await lock.query('SELECT pg_advisory_unlock(73190215)');lock.release();lock=null;
 await page.reload();await page.getByRole('button',{name:'Cuentas de prueba',exact:true}).click();await page.getByRole('row').filter({hasText:label}).getByText('Eliminación completada',{exact:true}).waitFor({timeout:25000});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM test_accounts WHERE batch_id=$1',[batch])).rows[0].n,0);
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.data/qa/admin-experience/mobile.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual((await db.query('SELECT user_id FROM profiles WHERE NOT synthetic AND user_id<>$1 ORDER BY user_id',[actor])).rows,before);
 console.log('PASS: admin tables, visible request loading, collapsed source library, 25-account deletion with durable 20/25 progress, completion after reload, mobile layout and real-account isolation.');
}catch(error){console.log('Deletion debug',JSON.stringify((await db.query('SELECT status,error_code,deletion_total,(SELECT count(*) FROM test_accounts WHERE batch_id=$1) AS remaining FROM test_batches WHERE id=$1',[batch])).rows));await mkdir('.data/qa/admin-experience',{recursive:true});await page.screenshot({path:'.data/qa/admin-experience/failure.png',fullPage:true});throw error;}finally{
 if(lock){await lock.query('SELECT pg_advisory_unlock_all()');lock.release();}
 await browser.close();await db.query('DELETE FROM audit_events WHERE actor_id=$1',[actor]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.query('DELETE FROM test_batches WHERE id=$1',[batch]);await db.query('DELETE FROM "user" WHERE id=$1',[actor]);await db.end();
}
