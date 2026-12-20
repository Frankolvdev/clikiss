import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);

test('Gem migration preserves old intent and synchronizes new and legacy writes',async()=>{
 assert(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname),'Local database only.');
 const db=new Pool({connectionString:process.env.DATABASE_URL}),client=await db.connect();
 try{
  await client.query('BEGIN');
  const schema='qa_gems_'+randomUUID().replaceAll('-','');
  await client.query(`CREATE SCHEMA ${schema}`);
  await client.query(`SET LOCAL search_path TO ${schema},public`);
  await client.query('CREATE TABLE "user"(id text PRIMARY KEY); CREATE TABLE profiles(user_id text PRIMARY KEY,adventure_available boolean NOT NULL DEFAULT false,published boolean NOT NULL DEFAULT false,suspended_at timestamptz,created_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE preferences(user_id text PRIMARY KEY)');
  await client.query("INSERT INTO profiles(user_id,adventure_available) VALUES('existing-adventure',true),('existing-unselected',false)");
  await client.query(await readFile(new URL('../db/migrations/038_profile_gems.sql',import.meta.url),'utf8'));
  assert.deepEqual((await client.query('SELECT user_id,gem,adventure_available FROM profiles ORDER BY user_id')).rows,[{user_id:'existing-adventure',gem:'tiger-eye',adventure_available:true},{user_id:'existing-unselected',gem:null,adventure_available:false}]);
  await client.query("INSERT INTO profiles(user_id,adventure_available) VALUES('legacy-seed',true)");
  assert.equal((await client.query("SELECT gem FROM profiles WHERE user_id='legacy-seed'")).rows[0].gem,'tiger-eye');
  for(const gem of ['quartz','ruby','emerald','tiger-eye','brilliant','diamond']){
   await client.query("UPDATE profiles SET gem=$1 WHERE user_id='legacy-seed'",[gem]);
   assert.equal((await client.query("SELECT adventure_available FROM profiles WHERE user_id='legacy-seed'")).rows[0].adventure_available,gem==='tiger-eye');
  }
  await client.query("UPDATE profiles SET adventure_available=true WHERE user_id='legacy-seed'");
  assert.equal((await client.query("SELECT gem FROM profiles WHERE user_id='legacy-seed'")).rows[0].gem,'tiger-eye');
  await client.query("UPDATE profiles SET adventure_available=false WHERE user_id='legacy-seed'");
  assert.equal((await client.query("SELECT gem FROM profiles WHERE user_id='legacy-seed'")).rows[0].gem,null);
  await assert.rejects(client.query("UPDATE profiles SET gem='unknown' WHERE user_id='legacy-seed'"),{code:'23514'});
 }finally{await client.query('ROLLBACK');client.release();await db.end();}
});
