import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import nextEnv from '@next/env';
import {purgeIdentityEvidence} from '../shared/identity-retention.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
test('expired evidence is removed from the review archive, queued for physical deletion and cannot authorize publication',async()=>{
 if(!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local database only.');
 const root=new Pool({connectionString:process.env.DATABASE_URL,max:1}),schema='identity_retention_'+randomUUID().replaceAll('-','');await root.query(`CREATE SCHEMA ${schema}`);const db=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema},public`,max:2});
 try{
  await db.query('CREATE TABLE "user"(id text PRIMARY KEY); CREATE TABLE media_assets(id uuid PRIMARY KEY,owner_id text,status text,created_at timestamptz DEFAULT now()); CREATE TABLE media_deletions(object_key text PRIMARY KEY,created_at timestamptz DEFAULT now()); CREATE TABLE audit_events(actor_id text,action text,target_id text,details jsonb)');
  for(const name of ['018_identity_and_media_review.sql','020_publication_participants.sql','023_manual_identity.sql'])await db.query(await readFile(new URL('../db/migrations/'+name,import.meta.url),'utf8'));
  for(const id of ['pending','approved']){
   await db.query('INSERT INTO "user" VALUES($1)',[id]);const submission=randomUUID();await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,details_encrypted,valid_until,purge_after) VALUES($1,$2,$2,'TEST-CODE',now(),$3,now()+interval '1 day',now()-interval '1 second')",[submission,id,Buffer.from('synthetic cipher fixture')]);
   await db.query('INSERT INTO identity_documents(submission_id,slot,object_key,bytes) VALUES($1,\'front\',$2,30)',[submission,randomUUID()]);await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 day')",[id,submission]);await db.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[id]);
  }
  assert.equal(await purgeIdentityEvidence(db),2);assert.equal((await db.query('SELECT count(*)::int AS n FROM identity_documents')).rows[0].n,0);assert.equal((await db.query('SELECT count(*)::int AS n FROM media_deletions WHERE identity_evidence')).rows[0].n,2);
  for(const row of (await db.query('SELECT user_id,status,details_encrypted,purged_at FROM identity_submissions')).rows){assert.equal(row.details_encrypted,null);assert(row.purged_at);assert.equal((await db.query('SELECT identity_can_publish($1) AS allowed',[row.user_id])).rows[0].allowed,false);if(row.user_id==='pending')assert.equal(row.status,'resubmit');}
  assert.equal(await purgeIdentityEvidence(db),0);assert.equal((await db.query("SELECT count(*)::int AS n FROM audit_events WHERE action='identity.evidence-purge'")).rows[0].n,2);
 }finally{await db.end();await root.query(`DROP SCHEMA ${schema} CASCADE`);await root.end();}
});
