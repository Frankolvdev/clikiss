import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';
import {request} from 'playwright';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=[],contexts=[],asset=randomUUID(),postId=randomUUID(),commentId=randomUUID(),password='QA-'+randomUUID()+'!',hash=await hashPassword(password);
const reviewId=randomUUID(),invitationId=randomUUID(),encounterId=randomUUID(),conversationId=randomUUID();
async function person(verified){
 const id=randomUUID();ids.push(id);const email=id+'@example.test';
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,$2,$3,true,now(),now())',[id,'QA profile safety',email]);
 await db.query("INSERT INTO profiles(user_id,name,birth_date,published) VALUES($1,'QA profile safety','1990-01-01',true)",[id]);
 await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[randomUUID(),id,hash]);
 const context=await request.newContext({baseURL:origin,extraHTTPHeaders:{Origin:origin}});contexts.push(context);
 let signed;for(let attempt=0;attempt<6;attempt++){signed=await context.post('/api/auth/sign-in/email',{data:{email,password}});if(signed.status()!==429)break;await new Promise(resolve=>setTimeout(resolve,11000));}assert.equal(signed.status(),200);
 assert.equal((await context.post('/api/v1/adult-consent',{data:{adult:true,acceptTerms:true,version:'adult-terms-2026-v1'}})).status(),200);
 let session;
 if(verified){session=randomUUID();await db.query("INSERT INTO identity_submissions(id,user_id,status,challenge,challenge_expires_at,valid_until) VALUES($1,$2,'approved','QA',now()+interval '1 day',now()+interval '1 year')",[session,id]);await db.query("INSERT INTO identity_verifications(user_id,session_id,provider,environment,status,is_adult,valid_until) VALUES($1,$2,'manual','live','approved',true,now()+interval '1 year')",[id,session]);}
 return {id,context,session};
}
try{
 const owner=await person(true),author=await person(true),viewer=await person(false),guest=await request.newContext({baseURL:origin});contexts.push(guest);
 await db.query("INSERT INTO media_assets(id,owner_id,object_key,mime,bytes,status,review_state,review_session_id,participants_declared,participant_count,approved_participants_revision) VALUES($1,$2,$4,'image/webp',100,'ready','approved',$3,true,0,0)",[asset,owner.id,owner.session,asset]);
 await db.query("INSERT INTO posts(id,author_id,media_id,caption,story) VALUES($1,$2,$3,'QA profile safety',false)",[postId,owner.id,asset]);
 await db.query("INSERT INTO comments(id,post_id,author_id,body,moderation_state) VALUES($1,$2,$3,'QA approved comment','approved')",[commentId,postId,author.id]);
 const pair=[owner.id,author.id].sort();
 await db.query("INSERT INTO conversations(id,user_low,user_high,kind) VALUES($1,$2,$3,'match')",[conversationId,...pair]);
 await db.query("INSERT INTO encounters(id,conversation_id,user_low,user_high,requested_by,status,low_confirmed_at,high_confirmed_at,confirmed_at) VALUES($1,$2,$3,$4,$3,'confirmed',now()-interval '8 days',now()-interval '8 days',now()-interval '8 days')",[encounterId,conversationId,...pair]);
 await db.query('INSERT INTO review_invitations(id,owner_id,recipient_id,encounter_id) VALUES($1,$2,$3,$4)',[invitationId,owner.id,author.id,encounterId]);
 await db.query("INSERT INTO reviews(id,invitation_id,body,stars,moderation_state,moderated_at) VALUES($1,$2,'QA respectful negative review',1,'approved',now())",[reviewId,invitationId]);
 const hasComment=async context=>{const response=await context.get('/api/v1/social/'+owner.id);assert.equal(response.status(),200);return (await response.json()).posts.find(post=>post.id===postId)?.comments.some(comment=>comment.id===commentId)??false;};
 const hasReview=async context=>{const response=await context.get('/api/v1/social/'+owner.id);assert.equal(response.status(),200);return (await response.json()).reviews.some(review=>review.id===reviewId);};
 assert.equal(await hasComment(guest),true,'The synthetic fixture must be public before testing restrictions.');
 assert.equal(await hasReview(guest),true,'The moderated encounter review must have passed its release window.');
 const failures=[];
 await db.query("INSERT INTO profile_interests(user_id,target_id,kind) VALUES($1,$2,'like')",[author.id,viewer.id]);
 await db.query('UPDATE profiles SET suspended_at=now() WHERE user_id=$1',[author.id]);
 for(const kind of ['like','pass'])if((await viewer.context.post('/api/v1/interests',{data:{targetId:author.id,kind}})).status()!==404)failures.push('Suspended target accepted '+kind);
 if((await db.query('SELECT 1 FROM profile_interests WHERE user_id=$1 AND target_id=$2',[viewer.id,author.id])).rowCount)failures.push('A suspended target produced an interest record');
 if((await db.query('SELECT 1 FROM conversations WHERE (user_low=$1 AND user_high=$2) OR (user_low=$2 AND user_high=$1)',[viewer.id,author.id])).rowCount)failures.push('A suspended target produced a match conversation');
 if(await hasComment(guest))failures.push('Suspended author comment remains public');
 await db.query('UPDATE profiles SET suspended_at=NULL WHERE user_id=$1',[author.id]);assert.equal(await hasComment(guest),true);
 for(const [blocker,blocked] of [[viewer.id,author.id],[author.id,viewer.id]]){
  await db.query('INSERT INTO user_blocks(user_id,target_id) VALUES($1,$2)',[blocker,blocked]);
  if(await hasComment(viewer.context))failures.push('Blocked author comment remains visible in direction '+(blocker===viewer.id?'outgoing':'incoming'));
  if(await hasReview(viewer.context))failures.push('Blocked author review remains visible in direction '+(blocker===viewer.id?'outgoing':'incoming'));
  if((await viewer.context.post('/api/v1/interests',{data:{targetId:author.id,kind:'like'}})).status()!==403)failures.push('Blocked target accepted a new like');
  assert.equal(await hasComment(owner.context),true,'A personal block must not remove a public comment for unrelated viewers.');
  assert.equal(await hasReview(owner.context),true,'A personal block must not remove a public review for unrelated viewers.');
  await db.query('DELETE FROM user_blocks WHERE user_id=$1 AND target_id=$2',[blocker,blocked]);
 }
 assert.deepEqual(failures,[]);
 assert.equal(await hasReview(viewer.context),true,'Unblocking must restore access to an otherwise public review.');
 await db.query('INSERT INTO user_blocks(user_id,target_id) VALUES($1,$2)',[owner.id,author.id]);
 assert.equal(await hasReview(guest),true,'Blocking the author must not erase a negative opinion for other visitors.');
 const progress=(await db.query('SELECT vip_progress($1) AS value',[owner.id])).rows[0].value;assert.equal(progress.validReviews,1);assert.equal(Number(progress.average),1,'A personal block must not improve the public trajectory score.');
 await db.query('DELETE FROM user_blocks WHERE user_id=$1 AND target_id=$2',[owner.id,author.id]);
 const restored=await viewer.context.post('/api/v1/interests',{data:{targetId:author.id,kind:'like'}});assert.equal(restored.status(),200,'Normal likes must remain available after restoration.');assert.equal((await restored.json()).match,true,'A valid mutual like must still create a match after restoration.');
 console.log('PASS: suspended profiles reject likes/passes; blocked comments and encounter reviews hidden in both directions; unblocking restores visibility; unrelated visitors and negative public trajectory scores remain unaffected.');
}finally{
 await Promise.all(contexts.map(context=>context.dispose()));await db.query('DELETE FROM reviews WHERE id=$1',[reviewId]);await db.query('DELETE FROM review_invitations WHERE id=$1',[invitationId]);await db.query('DELETE FROM posts WHERE author_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM audit_events WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM rate_limits WHERE actor_id=ANY($1::text[])',[ids]);await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[asset]);await db.end();
}
