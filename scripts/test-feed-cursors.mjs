import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),owner=randomUUID(),media=Array.from({length:64},()=>randomUUID()),posts=media.map(()=>randomUUID());
try{
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[owner,'QA feed cursor',owner+'@example.test']);
 await db.query("INSERT INTO profiles(user_id,name,birth_date,published) VALUES($1,'QA feed cursor','1990-01-01',true)",[owner]);
 await db.query("INSERT INTO staff_roles(user_id,role) VALUES($1,'superadmin')",[owner]);
 const session=(await db.query('SELECT session_id FROM identity_verifications WHERE user_id=$1',[owner])).rows[0].session_id;
 await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,review_state,review_session_id,participants_declared,participant_count,approved_participants_revision) SELECT id,$2,id::text,'image/webp',100,'ready','approved',$3,true,0,0 FROM unnest($1::uuid[]) id",[media,owner,session]);
 await db.query("INSERT INTO posts(id,author_id,media_id,caption,story,created_at) SELECT post_id,$3,asset_id,'QA feed cursor',false,'2099-01-01T00:00:00.000000Z'::timestamptz+(position-1)*interval '1 microsecond' FROM unnest($1::uuid[],$2::uuid[]) WITH ORDINALITY fixture(post_id,asset_id,position)",[posts,media,owner]);
 const found=[];let cursor=null;
 for(let page=0;page<20;page++){
  const params=new URLSearchParams({limit:'7'});
  if(cursor){params.set('at',String(cursor.createdAt));params.set('id',cursor.id);if(cursor.cursorAt)params.set('cursorAt',cursor.cursorAt);}
  const response=await fetch(origin+'/api/v1/feed?'+params);assert.equal(response.status,200);const value=await response.json();
  const own=value.items.filter(item=>item.profileId===owner);found.push(...own.map(item=>item.post.id));
  if(found.length===posts.length||!own.length||!value.nextCursor)break;cursor=value.nextCursor;
 }
 assert.equal(new Set(found).size,found.length,'Feed pagination must not repeat a post.');
 assert.equal(found.length,posts.length,'Feed pagination must preserve posts whose PostgreSQL timestamps share a millisecond.');
 assert.deepEqual(found,[...posts].reverse());
 for(const query of ['at=1e100','at=not-a-date','cursorAt=not-a-date'])assert.equal((await fetch(origin+'/api/v1/feed?'+query)).status,400,'Malformed cursors must return a validation error.');
 assert.equal((await fetch(origin+'/api/v1/feed?at=0')).status,200,'Legacy millisecond cursors remain supported.');
 console.log('PASS: feed cursors preserve 64 microsecond timestamps, ordering and unique pagination; invalid cursors rejected and legacy cursors supported.');
}finally{
 await db.query('DELETE FROM posts WHERE author_id=$1',[owner]);await db.query('DELETE FROM audit_events WHERE actor_id=$1',[owner]);await db.query('DELETE FROM "user" WHERE id=$1',[owner]);
 await db.query('DELETE FROM media_deletions WHERE object_key=ANY($1::text[])',[media]);await db.end();
}
