import {CommerceError} from './commerce-catalog.mjs';
import {awardMilestones,creditWallet,lockWallet,walletSummary} from './centenario-wallet.mjs';

export async function claimReferral(client,userId,code){
 const inviter=(await client.query('SELECT w.user_id,u."createdAt" FROM wallets w JOIN "user" u ON u.id=w.user_id WHERE w.referral_code=$1',[code])).rows[0];
 const invitee=(await client.query('SELECT "createdAt",now()-"createdAt"<interval \'24 hours\' AS fresh FROM "user" WHERE id=$1',[userId])).rows[0];
 if(!inviter||inviter.user_id===userId||!invitee.fresh||new Date(inviter.createdAt)>=new Date(invitee.createdAt))throw new CommerceError('REFERRAL_UNAVAILABLE','El código debe pertenecer a otra cuenta anterior a la suya y usarse durante sus primeras 24 horas.',409);
 if((await client.query("SELECT 1 FROM identity_verifications WHERE user_id=$1 AND status='approved'",[userId])).rowCount)throw new CommerceError('REFERRAL_LATE','Registre la invitación antes de completar su verificación.',409);
 const row=(await client.query('INSERT INTO wallet_referrals(invitee_id,referrer_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING invitee_id',[userId,inviter.user_id])).rows[0];
 if(!row){const existing=(await client.query('SELECT referrer_id FROM wallet_referrals WHERE invitee_id=$1',[userId])).rows[0];if(existing.referrer_id!==inviter.user_id)throw new CommerceError('REFERRAL_EXISTS','Esta cuenta ya tiene una invitación registrada.',409);}
 return {ok:true};
}
export async function processRewards(db,limit=50,userIds=null){
 const ids=(await db.query(`SELECT p.user_id FROM profiles p WHERE NOT p.synthetic AND p.suspended_at IS NULL AND identity_verified_without_exemption(p.user_id)
 AND ($2::text[] IS NULL OR p.user_id=ANY($2)) AND (NOT EXISTS(SELECT 1 FROM wallet_movements WHERE event_key='reward:verified:'||p.user_id)
 OR (p.bio<>'' AND char_length(p.bio)>=20 AND p.location<>'' AND p.gender<>'' AND p.gem IS NOT NULL AND cardinality(p.interests)>0 AND media_is_public(p.avatar_id)
 AND NOT EXISTS(SELECT 1 FROM wallet_movements WHERE event_key='reward:profile:'||p.user_id))) ORDER BY p.user_id LIMIT $1`,[limit,userIds])).rows;
 for(const row of ids){const client=await db.connect();try{await client.query('BEGIN');await lockWallet(client,row.user_id);await awardMilestones(client,row.user_id);await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
 const referrals=(await db.query(`SELECT r.invitee_id,r.referrer_id FROM wallet_referrals r
 JOIN profiles a ON a.user_id=r.invitee_id JOIN profiles b ON b.user_id=r.referrer_id
 WHERE r.rewarded_at IS NULL AND ($2::text[] IS NULL OR r.invitee_id=ANY($2))
 AND identity_verified_without_exemption(a.user_id) AND identity_verified_without_exemption(b.user_id)
 AND NOT a.synthetic AND NOT b.synthetic AND a.suspended_at IS NULL AND b.suspended_at IS NULL
 AND char_length(a.bio)>=20 AND char_length(b.bio)>=20 AND media_is_public(a.avatar_id) AND media_is_public(b.avatar_id)
 AND (SELECT count(*) FROM wallet_movements paid WHERE paid.user_id=r.referrer_id AND paid.event_key LIKE 'reward:referral:%:referrer' AND paid.created_at>=date_trunc('month',now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City')<5
 ORDER BY r.created_at,r.invitee_id LIMIT $1`,[limit,userIds])).rows;
 for(const referral of referrals){const client=await db.connect();try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(384623)');
  const row=(await client.query('SELECT * FROM wallet_referrals WHERE invitee_id=$1 AND rewarded_at IS NULL FOR UPDATE',[referral.invitee_id])).rows[0];
  if(row){
   for(const id of [row.invitee_id,row.referrer_id].sort())await lockWallet(client,id);
   const states=await Promise.all([walletSummary(client,row.invitee_id),walletSummary(client,row.referrer_id)]);
   const count=(await client.query("SELECT count(*)::int AS n FROM wallet_movements WHERE user_id=$1 AND event_key LIKE 'reward:referral:%:referrer' AND created_at>=date_trunc('month',now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City'",[row.referrer_id])).rows[0].n;
   if(states.every(state=>state.milestones.verified&&state.milestones.complete&&!state.frozen&&!state.debt)&&count<5){
    for(const id of [row.invitee_id,row.referrer_id])await creditWallet(client,id,{key:'reward:referral:'+row.invitee_id+':'+(id===row.referrer_id?'referrer':'invitee'),amount:20,source:'promotional',description:'Invitación con perfil completo e identidad verificada'});
    await client.query('UPDATE wallet_referrals SET rewarded_at=now() WHERE invitee_id=$1',[row.invitee_id]);
   }
  }
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}
 return ids.length;
}
