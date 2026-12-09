import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
test('migration quarantines legacy media and enforces identity plus individual review',async()=>{
 if(!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local test database only.');
 const root=new Pool({connectionString:process.env.DATABASE_URL,max:1}),schema='identity_test_'+randomUUID().replaceAll('-','');await root.query(`CREATE SCHEMA ${schema}`);
 const db=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema},public`,max:1});
 try{
  await db.query('CREATE TABLE "user"(id text PRIMARY KEY); CREATE TABLE media_assets(id uuid PRIMARY KEY,owner_id text REFERENCES "user"(id) ON DELETE CASCADE,status text,created_at timestamptz DEFAULT now())');
  const id=randomUUID(),session=randomUUID(),workflow=randomUUID();await db.query('INSERT INTO "user" VALUES(\'owner\'),(\'moderator\')');await db.query("INSERT INTO media_assets(id,owner_id,status) VALUES($1,'owner','ready')",[id]);
  await db.query(await readFile(new URL('../db/migrations/018_identity_and_media_review.sql',import.meta.url),'utf8'));
  const publicMedia=async()=>(await db.query('SELECT media_is_public($1) AS allowed',[id])).rows[0].allowed;
  assert.equal((await db.query('SELECT review_state FROM media_assets')).rows[0].review_state,'pending');assert.equal(await publicMedia(),false);
  await db.query("INSERT INTO identity_verifications(user_id,session_id,workflow_id,environment,launch_url,status,is_adult,valid_until) VALUES('owner',$1,$2,'live','https://verify.didit.me/test','approved',true,now()+interval '1 day')",[session,workflow]);assert.equal(await publicMedia(),false);
  await db.query("UPDATE media_assets SET review_state='approved',review_session_id=$1",[session]);assert.equal(await publicMedia(),true);
  await db.query("ALTER TABLE media_assets ADD COLUMN mime text DEFAULT 'image/webp'");
  await db.query(await readFile(new URL('../db/migrations/019_photo_face_match.sql',import.meta.url),'utf8'));assert.equal(await publicMedia(),false,'Manual approval cannot bypass photo face matching');
  await db.query("UPDATE media_assets SET face_state='matched',face_session_id=$1",[session]);assert.equal(await publicMedia(),true);
  for(const update of ["status='review'","environment='sandbox'","is_adult=false","valid_until=now()-interval '1 second'","session_id='"+randomUUID()+"'"]){
   await db.query('BEGIN');await db.query('UPDATE identity_verifications SET '+update);assert.equal(await publicMedia(),false);await db.query('ROLLBACK');
  }
  await db.query("UPDATE media_assets SET review_state='rejected'");assert.equal(await publicMedia(),false);
  await db.query("DELETE FROM \"user\" WHERE id='owner'");assert.equal((await db.query('SELECT count(*)::int AS n FROM identity_verifications')).rows[0].n,0);
 }finally{await db.end();await root.query(`DROP SCHEMA ${schema} CASCADE`);await root.end();}
});
