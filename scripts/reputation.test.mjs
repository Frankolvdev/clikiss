import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);

test('Trajectory counts mutually confirmed, moderated, distinct verified people; ages, averages, recency and restrictions apply live',async()=>{
 assert(['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname),'Local database only.');
 const db=new Pool({connectionString:process.env.DATABASE_URL}),client=await db.connect();
 const progress=async id=>(await client.query('SELECT vip_progress($1) AS p',[id])).rows[0].p;
 async function person(days=100){const id=randomUUID(),submission=randomUUID();await client.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'QA trajectory\',$2,true,now()-make_interval(days=>$3),now())',[id,id+'@example.test',days]);await client.query("INSERT INTO profiles(user_id,name,gem,published,birth_date) VALUES($1,'QA trajectory','tiger-eye',true,'1990-01-01')",[id]);await client.query("INSERT INTO adult_consents(user_id,policy_version) VALUES($1,'adult-terms-2026-v1')",[id]);await client.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,document_type,valid_until,purge_after) VALUES($1,$2,'approved','QA',now()+interval '1 day','passport',now()+interval '1 year',now()+interval '1 year')",[submission,id]);await client.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[id,submission]);return id;}
 try{
  await client.query('BEGIN');const owner=await person(35),reviews=[],authors=[];
  for(let index=0;index<15;index++){
   const author=await person();authors.push(author);const pair=(await client.query('SELECT LEAST($1::text,$2::text) AS low,GREATEST($1::text,$2::text) AS high',[owner,author])).rows[0],conversation=randomUUID(),encounter=randomUUID(),invitation=randomUUID(),other=randomUUID(),review=randomUUID();reviews.push(review);
   await client.query("INSERT INTO conversations(id,user_low,user_high,kind) VALUES($1,$2,$3,'direct')",[conversation,pair.low,pair.high]);
   await client.query("INSERT INTO encounters(id,conversation_id,user_low,user_high,requested_by,status,low_confirmed_at,high_confirmed_at,confirmed_at) VALUES($1,$2,$3,$4,$5,'confirmed',now(),now(),now())",[encounter,conversation,pair.low,pair.high,owner]);
   await client.query('INSERT INTO review_invitations(id,owner_id,recipient_id,encounter_id) VALUES($1,$2,$3,$4),($5,$3,$2,$4)',[invitation,owner,author,encounter,other]);
   await client.query("INSERT INTO reviews(id,invitation_id,body,stars,moderation_state,moderated_at) VALUES($1,$2,'QA respectful experience',5,'approved',now())",[review,invitation]);
   assert.equal((await client.query('SELECT review_is_public($1) AS allowed',[review])).rows[0].allowed,false,'One opinion must wait for its counterpart or seven days.');
   if(index===0){await client.query("UPDATE encounters SET confirmed_at=now()-interval '7 days' WHERE id=$1",[encounter]);assert.equal((await client.query('SELECT review_is_public($1) AS allowed',[review])).rows[0].allowed,true);}
   await client.query("INSERT INTO reviews(id,invitation_id,body,stars) VALUES($1,$2,'QA reciprocal pending moderation',5)",[randomUUID(),other]);
   assert.equal((await client.query('SELECT review_is_public($1) AS allowed',[review])).rows[0].allowed,true);
   if(index===4)assert.equal((await progress(owner)).level,'vip');
  }
  assert.equal((await progress(owner)).level,'vip','VIP+ also requires 90 days.');await client.query('UPDATE "user" SET "createdAt"=now()-interval \'100 days\' WHERE id=$1',[owner]);assert.equal((await progress(owner)).level,'vip-plus');assert.equal((await progress(owner)).validReviews,15);
  const legacy=randomUUID();await client.query('INSERT INTO review_invitations(id,owner_id,recipient_id) VALUES($1,$2,$3)',[legacy,owner,authors[0]]);await client.query("INSERT INTO reviews(id,invitation_id,body,stars,moderation_state) VALUES($1,$2,'QA legacy preserved',5,'approved')",[randomUUID(),legacy]);assert.equal((await progress(owner)).validReviews,15,'Legacy opinions cannot fabricate mutual confirmation.');
  await client.query('UPDATE reviews SET stars=4 WHERE id=ANY($1::uuid[])',[reviews.slice(0,5)]);assert.equal((await progress(owner)).level,'vip','The rounded display must not promote an average below 4.7.');await client.query('UPDATE reviews SET stars=5 WHERE id=ANY($1::uuid[])',[reviews]);
  await client.query("UPDATE reviews SET created_at=now()-interval '7 months' WHERE id=ANY($1::uuid[])",[reviews]);assert.equal((await progress(owner)).level,'none','Recent opinions are required.');await client.query('UPDATE reviews SET created_at=now() WHERE id=ANY($1::uuid[])',[reviews]);
  await client.query('UPDATE profiles SET synthetic=true WHERE user_id=$1',[authors[0]]);assert.equal((await progress(owner)).validReviews,14);await client.query('UPDATE profiles SET synthetic=false WHERE user_id=$1',[authors[0]]);
  await client.query("UPDATE identity_verifications SET valid_until=now()-interval '1 minute' WHERE user_id=$1",[authors[0]]);assert.equal((await progress(owner)).validReviews,14);await client.query("INSERT INTO staff_roles(user_id,role) VALUES($1,'superadmin')",[authors[0]]);assert.equal((await client.query('SELECT identity_can_publish($1) AS allowed',[authors[0]])).rows[0].allowed,true);assert.equal((await client.query('SELECT review_is_public($1) AS allowed',[reviews[0]])).rows[0].allowed,false,'Staff publishing exemptions do not replace reviewer identity.');await client.query('DELETE FROM staff_roles WHERE user_id=$1',[authors[0]]);await client.query("UPDATE identity_verifications SET provider='manual',environment='live',status='approved',is_adult=true,session_id=(SELECT id FROM identity_submissions WHERE user_id=$1 AND status='approved' ORDER BY created_at DESC LIMIT 1),valid_until=now()+interval '1 year' WHERE user_id=$1",[authors[0]]);
  await client.query('UPDATE reviews SET hidden_at=now() WHERE id=$1',[reviews[0]]);assert.equal((await progress(owner)).level,'vip');await client.query('UPDATE reviews SET hidden_at=NULL WHERE id=$1',[reviews[0]]);
  await client.query("INSERT INTO vip_restrictions(user_id,active,reason) VALUES($1,true,'QA confirmed manipulation')",[owner]);assert.equal((await progress(owner)).level,'none');await client.query('UPDATE vip_restrictions SET active=false WHERE user_id=$1',[owner]);assert.equal((await progress(owner)).level,'vip-plus');
  await client.query("UPDATE identity_verifications SET valid_until=now()-interval '1 minute' WHERE user_id=$1",[owner]);assert.equal((await progress(owner)).level,'none');
  await client.query('UPDATE vip_restrictions SET updated_by=$1 WHERE user_id=$1',[owner]);
  await client.query('DELETE FROM reviews WHERE invitation_id IN (SELECT id FROM review_invitations WHERE owner_id=$1 OR recipient_id=$1)',[owner]);
  await client.query('DELETE FROM "user" WHERE id=$1',[owner]);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM reputation_queue WHERE user_id=$1',[owner])).rows[0].n,0,'Account deletion must not recreate a trajectory task for the deleted account.');
 }finally{await client.query('ROLLBACK');client.release();await db.end();}
});
