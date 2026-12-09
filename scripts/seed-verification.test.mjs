import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);

test('seed repair approves existing fixtures only, preserves real accounts, requires adult test-batch membership and leaves later uploads pending',async()=>{
 if(!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local database only.');
 const root=new Pool({connectionString:process.env.DATABASE_URL}),schema='seed_verification_'+randomUUID().replaceAll('-','');await root.query(`CREATE SCHEMA ${schema}`);
 const db=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema},public`});
 try{
  await db.query(`CREATE TABLE "user"(id text PRIMARY KEY,email text);
   CREATE TABLE profiles(user_id text PRIMARY KEY,synthetic boolean,birth_date date,avatar_id uuid);
   CREATE TABLE test_batches(id uuid PRIMARY KEY,status text,source text);
   CREATE TABLE test_accounts(user_id text PRIMARY KEY,batch_id uuid);
   CREATE TABLE test_import_assets(user_id text,media_id uuid);
   CREATE TABLE media_assets(id uuid PRIMARY KEY,owner_id text,status text DEFAULT 'ready',created_at timestamptz DEFAULT now());
   CREATE TABLE posts(author_id text,media_id uuid,created_at timestamptz DEFAULT now(),publication_started_at timestamptz);
   CREATE TABLE media_deletions(object_key text PRIMARY KEY);
   CREATE TABLE audit_events(actor_id text,action text,target_id text,details jsonb);`);
  for(const name of ['018_identity_and_media_review.sql','020_publication_participants.sql','023_manual_identity.sql'])await db.query(await readFile(new URL('../db/migrations/'+name,import.meta.url),'utf8'));
  const batch=randomUUID(),assets={};await db.query("INSERT INTO test_batches VALUES($1,'ready','folders')",[batch]);
  for(const id of ['seed','real','flag-only','minor','wrong-email']){
   assets[id]=randomUUID();await db.query('INSERT INTO "user" VALUES($1,$2)',[id,id==='wrong-email'?'fixture@example.com':id+'@example.test']);
   await db.query('INSERT INTO profiles VALUES($1,$2,$3,$4)',[id,id!=='real',id==='minor'?'2020-01-01':'1990-01-01',assets[id]]);
   await db.query('INSERT INTO media_assets(id,owner_id) VALUES($1,$2)',[assets[id],id]);
   if(!['real','flag-only'].includes(id))await db.query('INSERT INTO test_accounts VALUES($1,$2)',[id,batch]);
  }
  await db.query('INSERT INTO test_import_assets VALUES($1,$2)',['seed',assets.seed]);
  await db.query(await readFile(new URL('../db/migrations/025_seed_verification.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../db/migrations/026_existing_seed_content.sql',import.meta.url),'utf8'));
  await db.query(await readFile(new URL('../db/migrations/030_seed_import_invariants.sql',import.meta.url),'utf8'));
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[assets.seed])).rows[0].allowed,true);
  assert.equal((await db.query("SELECT provider,environment FROM identity_verifications WHERE user_id='seed'")).rows[0].provider,'seed');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM identity_submissions')).rows[0].n,0);
  for(const id of ['real','flag-only','minor','wrong-email']){
   assert.equal((await db.query('SELECT identity_can_publish($1) AS allowed',[id])).rows[0].allowed,false);
   assert.equal((await db.query('SELECT review_state FROM media_assets WHERE id=$1',[assets[id]])).rows[0].review_state,'pending');
   await assert.rejects(db.query('SELECT approve_seed_fixtures($1,$2::uuid[])',[id,[assets[id]]]),/NOT_A_SEED_ACCOUNT/);
  }
  // Reproduce an old importer: it inserts rows without calling the new helper.
  const legacyBatch=randomUUID(),legacyAvatar=randomUUID();
  await db.query("INSERT INTO test_batches VALUES($1,'ready','legacy')",[legacyBatch]);
  await db.query("INSERT INTO \"user\" VALUES('old-importer','old-importer@example.test'); INSERT INTO profiles(user_id,synthetic,birth_date) VALUES('old-importer',true,'1990-01-01')");
  await db.query("INSERT INTO media_assets(id,owner_id) VALUES($1,'old-importer')",[legacyAvatar]);
  await db.query("UPDATE profiles SET avatar_id=$1 WHERE user_id='old-importer'",[legacyAvatar]);
  await db.query("INSERT INTO test_accounts VALUES('old-importer',$1)",[legacyBatch]);
  assert.equal((await db.query("SELECT identity_can_publish('old-importer') AS allowed")).rows[0].allowed,true);
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[legacyAvatar])).rows[0].allowed,true);
  const imported=randomUUID(),ordinaryUpload=randomUUID();
  await db.query("INSERT INTO media_assets(id,owner_id) VALUES($1,'old-importer'),($2,'old-importer')",[imported,ordinaryUpload]);
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[imported])).rows[0].allowed,false);
  await db.query("INSERT INTO test_import_assets VALUES('old-importer',$1)",[imported]);
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[imported])).rows[0].allowed,true);
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[ordinaryUpload])).rows[0].allowed,false);
  const revision=(await db.query('SELECT review_revision FROM media_assets WHERE id=$1',[imported])).rows[0].review_revision;
  await db.query('UPDATE test_import_assets SET media_id=media_id WHERE media_id=$1',[imported]);
  assert.equal((await db.query('SELECT review_revision FROM media_assets WHERE id=$1',[imported])).rows[0].review_revision,revision);
  const manual=randomUUID();
  await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,valid_until) VALUES($1,'real','approved','TEST',now(),now()+interval '1 day')",[manual]);
  await db.query("INSERT INTO identity_verifications(user_id,session_id,environment,status,provider,is_adult,valid_until) VALUES('real',$1,'live','approved','manual',true,now()+interval '1 day')",[manual]);
  await db.query("INSERT INTO adult_consents(user_id,policy_version) VALUES('real','adult-terms-2026-v1')");
  assert.equal((await db.query("SELECT identity_can_publish('real') AS allowed")).rows[0].allowed,true);
  await db.query("DELETE FROM adult_consents WHERE user_id='real'");
  assert.equal((await db.query("SELECT identity_can_publish('real') AS allowed")).rows[0].allowed,false);
  const later=randomUUID();await db.query("INSERT INTO media_assets(id,owner_id) VALUES($1,'seed')",[later]);
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[later])).rows[0].allowed,false);
  await db.query("SELECT approve_seed_fixtures('seed',$1::uuid[])",[[assets.real]]);
  assert.equal((await db.query('SELECT review_state FROM media_assets WHERE id=$1',[assets.real])).rows[0].review_state,'pending');
  await db.query("SELECT approve_seed_fixtures('seed',$1::uuid[])",[[later]]);
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[later])).rows[0].allowed,true);
  await db.query("UPDATE profiles SET synthetic=false WHERE user_id='seed'");
  assert.equal((await db.query('SELECT media_is_public($1) AS allowed',[assets.seed])).rows[0].allowed,false);
 }finally{await db.end();await root.query(`DROP SCHEMA ${schema} CASCADE`);await root.end();}
});
