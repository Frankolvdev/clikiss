import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {chromium} from 'playwright';
import sharp from 'sharp';
import nextEnv from '@next/env';
import {putMedia,removeMedia} from '../shared/media-storage.mjs';
import {ADULT_POLICY_VERSION} from '../shared/adult-consent.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)||process.env.S3_BUCKET)throw Error('Local services and media only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),owner=randomUUID(),asset=randomUUID(),story=randomUUID(),password='QA-'+randomUUID()+'!',email=owner+'@example.test';
const bytes=await sharp({create:{width:180,height:240,channels:3,background:'#b63557'}}).png().toBuffer();
const browser=await chromium.launch({channel:'msedge',headless:true}),context=await browser.newContext(),guest=await browser.newContext();
async function assertRetained(){
 const row=(await db.query('SELECT deleted_at FROM posts WHERE id=$1',[story])).rows[0];assert(row);assert.equal(row.deleted_at,null,'Publishing new content must not silently delete a delayed story awaiting moderation.');
 for(const media of (await db.query('SELECT id FROM media_assets WHERE owner_id=$1',[owner])).rows)assert.equal((await guest.request.get(origin+'/api/v1/media/'+media.id)).status(),404);
 const profile=await guest.request.get(origin+'/api/v1/social/'+owner);assert.equal(profile.status(),200);assert.equal((await profile.json()).posts.length,0);
}
async function confirmDeclaration(page){const dialog=page.getByRole('dialog',{name:'¿Quién aparece en este contenido?',exact:true});await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'Enviar a revisión',exact:true}).click();}
try{
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[owner,'QA pending stories',email]);
 await db.query("INSERT INTO profiles(user_id,name,published,birth_date) VALUES($1,'QA pending stories',true,'1990-01-01')",[owner]);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),owner,await hashPassword(password)]);
 await db.query("INSERT INTO staff_roles(user_id,role) VALUES($1,'superadmin')",[owner]);
 await putMedia(asset,bytes,'image/png');
 await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,participants_declared) VALUES($1,$2,$3,'image/png',$4,'ready',true)",[asset,owner,asset,bytes.length]);
 await db.query("INSERT INTO posts(id,author_id,media_id,caption,story,created_at,expires_at) VALUES($1,$2,$3,'QA delayed pending story',true,now()-interval '2 days',now()-interval '1 day')",[story,owner,asset]);
 assert.equal((await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email,password}})).status(),200);
 assert.equal((await context.request.post(origin+'/api/v1/adult-consent',{headers:{Origin:origin},data:{adult:true,acceptTerms:true,version:ADULT_POLICY_VERSION}})).status(),200);
 const page=await context.newPage();await page.goto(origin+'/?wallet=return');await page.getByRole('button',{name:'Mi perfil social',exact:true}).click();
 const profile=page.locator('.social-dialog');await profile.getByText('QA delayed pending story',{exact:true}).waitFor();
 const form=profile.locator('.social-composer');await form.locator('input[type=file]').setInputFiles({name:'new-profile.png',mimeType:'image/png',buffer:bytes});await form.getByRole('textbox',{name:'Descripción de la publicación',exact:true}).fill('QA new profile post');await form.getByRole('button',{name:'Publicar',exact:true}).click();await confirmDeclaration(page);
 await profile.getByText('Archivo enviado a revisión. Será visible después de aprobarse.',{exact:true}).waitFor();await assertRetained();
 await profile.getByRole('button',{name:'Cerrar perfil',exact:true}).click();await page.locator('.side-nav').getByRole('button',{name:'Descubrir',exact:true}).click();await page.getByRole('button',{name:/Momentos/}).first().click();await page.getByRole('button',{name:'Publicar',exact:true}).click();
 const composer=page.getByRole('dialog',{name:'Crea una publicación',exact:true});await composer.locator('input[type=file]').setInputFiles({name:'new-feed.png',mimeType:'image/png',buffer:bytes});await composer.getByRole('textbox',{name:'Descripción',exact:true}).fill('QA new feed post');await composer.getByRole('button',{name:'Enviar a revisión',exact:true}).click();await confirmDeclaration(page);await composer.waitFor({state:'hidden'});await assertRetained();
 assert.equal((await db.query('SELECT count(*)::int AS n FROM posts WHERE author_id=$1 AND deleted_at IS NULL',[owner])).rows[0].n,3);
 assert.equal((await context.request.delete(origin+'/api/v1/posts/'+story,{headers:{Origin:origin}})).status(),200);
 assert.notEqual((await db.query('SELECT deleted_at FROM posts WHERE id=$1',[story])).rows[0].deleted_at,null,'Explicit deletion must remain available.');
 console.log('PASS: both profile and feed publishing preserve delayed pending stories; new content and the retained story remain private pending moderation.');
}finally{
 await browser.close();const objects=(await db.query('SELECT object_key,preview_key,loop_key FROM media_assets WHERE owner_id=$1',[owner])).rows.flatMap(row=>[row.object_key,row.preview_key,row.loop_key]).filter(Boolean);
 await db.query('DELETE FROM posts WHERE author_id=$1',[owner]);await db.query('DELETE FROM audit_events WHERE actor_id=$1',[owner]);await db.query('DELETE FROM rate_limits WHERE actor_id=$1',[owner]);await db.query('DELETE FROM "user" WHERE id=$1',[owner]);for(const key of objects){await removeMedia(key);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[key]);}await db.end();
}
