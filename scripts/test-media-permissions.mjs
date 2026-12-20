import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {request} from 'playwright';
import sharp from 'sharp';
import nextEnv from '@next/env';
import {putMedia,removeMedia} from '../shared/media-storage.mjs';
import {ADULT_POLICY_VERSION} from '../shared/adult-consent.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname)||process.env.S3_BUCKET)throw Error('Local services and media only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],contexts=[],asset=randomUUID(),post=randomUUID(),session=randomUUID(),password='QA-'+randomUUID()+'!',hash=await hashPassword(password);
async function person(role=null){
 const id=randomUUID(),email=id+'@example.test';ids.push(id);
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[id,'QA media permissions',email]);
 await db.query("INSERT INTO profiles(user_id,name,published,birth_date) VALUES($1,'QA media permissions',true,'1990-01-01')",[id]);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);
 if(role)await db.query('INSERT INTO staff_roles(user_id,role) VALUES($1,$2)',[id,role]);
 const context=await request.newContext({baseURL:origin,extraHTTPHeaders:{Origin:origin}});contexts.push(context);
 let signed;for(let attempt=0;attempt<6;attempt++){signed=await context.post('/api/auth/sign-in/email',{data:{email,password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);
 assert.equal((await context.post('/api/v1/adult-consent',{data:{adult:true,acceptTerms:true,version:ADULT_POLICY_VERSION}})).status(),200);
 return {id,context};
}
try{
 const owner=await person(),moderator=await person('moderator'),admin=await person('admin'),support=await person('support'),stranger=await person(),viewer=await person(),guest=await request.newContext({baseURL:origin});contexts.push(guest);
 await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,valid_until) VALUES($1,$2,'approved','QA',now()+interval '1 day',now()+interval '1 year')",[session,owner.id]);
 await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[owner.id,session]);
 const bytes=await sharp({create:{width:48,height:64,channels:3,background:'#a83558'}}).webp().toBuffer();await putMedia(asset,bytes,'image/webp');await putMedia(asset+'.preview',bytes,'image/webp');
 await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,preview_key,participants_declared) VALUES($1,$2,$3,'image/webp',$4,'ready',$5,true)",[asset,owner.id,asset,bytes.length,asset+'.preview']);
 await db.query("INSERT INTO posts(id,author_id,media_id,caption,story) VALUES($1,$2,$3,'QA permissions fixture',false)",[post,owner.id,asset]);
 const route='/api/v1/media/'+asset;
 for(const context of [guest,support.context,stranger.context])assert.equal((await context.get(route+'?moderation=1')).status(),404,'Only the review team may read pending content.');
 assert.equal((await owner.context.get(route+'?review=1')).status(),200);
 for(const staff of [moderator,admin])assert.equal((await staff.context.get(route+'?moderation=1')).status(),200);
 for(const other of [moderator,admin,support,stranger])await db.query('INSERT INTO user_blocks(user_id,target_id) VALUES($1,$2)',[owner.id,other.id]);
 for(const staff of [moderator,admin])assert.equal((await staff.context.get(route+'?moderation=1')).status(),200,'A personal block must not disable authorized backoffice moderation.');
 for(const context of [guest,support.context,stranger.context])assert.equal((await context.get(route+'?moderation=1')).status(),404);
 const simultaneous=await Promise.all(Array.from({length:12},(_,index)=>(index%2?admin:moderator).context.get(route+'?moderation=1&variant=thumbnail')));assert(simultaneous.every(response=>response.status()===200));
 await db.query("UPDATE media_assets SET review_state='approved',review_session_id=$2,approved_participants_revision=participants_revision WHERE id=$1",[asset,session]);
 assert.equal((await guest.get(route)).status(),200);
 for(const other of [moderator,admin,support,stranger])assert.equal((await other.context.get(route)).status(),404,'Ordinary browsing must still respect personal blocks, including staff accounts.');
 for(const other of [support,stranger])assert.equal((await other.context.get(route+'?moderation=1')).status(),404,'An unauthorized moderation flag must never bypass blocks.');
 await db.query("UPDATE staff_roles SET role='support' WHERE user_id=$1",[moderator.id]);assert.equal((await moderator.context.get(route+'?moderation=1')).status(),404,'Role revocation must take effect on the next request.');
 await db.query("UPDATE staff_roles SET role='moderator' WHERE user_id=$1",[moderator.id]);assert.equal((await moderator.context.get(route+'?moderation=1')).status(),200);
 for(const type of ['like','save']){
  const changed=await Promise.all(Array.from({length:8},()=>viewer.context.patch('/api/v1/posts/'+post,{data:{type,value:true}})));assert(changed.every(response=>response.status()===200),'Concurrent repeat actions must succeed without duplicates.');
  const table=type==='like'?'post_likes':'post_saves';assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE post_id=$1 AND user_id=$2`,[post,viewer.id])).rows[0].n,1);
 }
 const saved=await (await viewer.context.get('/api/v1/feed?filter=saved')).json();assert(saved.items.some(item=>item.post.id===post));
 const otherSaved=await (await owner.context.get('/api/v1/feed?filter=saved')).json();assert(!otherSaved.items.some(item=>item.post.id===post),'Saved posts belong only to the account that saved them.');
 for(const type of ['like','save']){const undone=await Promise.all(Array.from({length:8},()=>viewer.context.patch('/api/v1/posts/'+post,{data:{type,value:false}})));assert(undone.every(response=>response.status()===200));}
 assert.equal((await db.query('SELECT count(*)::int AS n FROM post_likes WHERE post_id=$1',[post])).rows[0].n,0);assert.equal((await db.query('SELECT count(*)::int AS n FROM post_saves WHERE post_id=$1',[post])).rows[0].n,0);
 console.log('PASS: private review permissions despite personal blocks, ordinary browsing blocks, unprivileged flags denied, role revocation, simultaneous previews and idempotent concurrent likes/saves with account isolation.');
}finally{
 await Promise.all(contexts.map(context=>context.dispose()));await db.query('DELETE FROM posts WHERE author_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM rate_limits WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);for(const key of [asset,asset+'.preview']){await removeMedia(key);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[key]);}await db.end();
}
