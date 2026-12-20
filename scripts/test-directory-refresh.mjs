import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),id=randomUUID(),tag='qadir'+randomUUID().slice(0,8);
let browser;
try{
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[id,'Directory Before',id+'@example.test']);
 await db.query("INSERT INTO profiles(user_id,name,published,birth_date,location) VALUES($1,'Directory Before',true,'1990-01-01',$2)",[id,tag]);
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();
 // Isolate discovery to this fixture without changing the production endpoint.
 await page.route('**/api/v1/profiles?*',async route=>{const url=new URL(route.request().url());url.searchParams.set('location',tag);await route.continue({url:url.href});});
 await page.route('**/api/v1/profiles',async route=>{const url=new URL(route.request().url());url.searchParams.set('location',tag);await route.continue({url:url.href});});
 await page.goto(origin);await page.locator('.experience-connections').click();await page.locator('.profile-card-wrap h2').filter({hasText:'Directory Before'}).waitFor();
 await page.waitForTimeout(1000);
 await db.query("UPDATE profiles SET name='Directory After' WHERE user_id=$1",[id]);
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.locator('.profile-card-wrap h2').filter({hasText:'Directory After'}).waitFor({timeout:7000});
 await db.query("UPDATE profiles SET name='Directory Synced' WHERE user_id=$1",[id]);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('conecta-chat-event',{detail:{type:'account'}})));
 await page.locator('.profile-card-wrap h2').filter({hasText:'Directory Synced'}).waitFor({timeout:7000});
 await db.query("UPDATE profiles SET name='Directory Reconnected' WHERE user_id=$1",[id]);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('conecta-chat-event',{detail:{type:'sync'}})));
 await page.locator('.profile-card-wrap h2').filter({hasText:'Directory Reconnected'}).waitFor({timeout:7000});
 await db.query('UPDATE profiles SET published=false WHERE user_id=$1',[id]);
 await page.evaluate(()=>{for(let index=0;index<12;index++)window.dispatchEvent(new CustomEvent('conecta-chat-event',{detail:{type:'account'}}));});
 await page.getByText('No hay más perfiles por ahora',{exact:true}).waitFor({timeout:7000});
 let calls=0;page.on('request',request=>{if(new URL(request.url()).pathname==='/api/v1/profiles')calls++;});
 await page.waitForTimeout(500);const idle=calls;await page.waitForTimeout(1600);assert.equal(calls,idle,'Directory refresh must not use periodic HTTP polling.');
 console.log('PASS: directory reloads on focus, account and reconnect sync updates, including profiles with no posts; hidden profiles disappear and idle screens do not poll.');
}finally{await browser?.close();await db.query('DELETE FROM "user" WHERE id=$1',[id]);await db.end();}
