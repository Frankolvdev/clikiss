import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json,requireUser} from './http';
import {ensureProfile} from './profiles';
import {moderationNotice} from '../shared/moderation-notifications.mjs';
import {TRAJECTORY_REQUIREMENTS} from '../shared/reputation.mjs';
import {commerceSchema} from '../shared/commerce-environment.mjs';

export async function reputation(request:Request){
 const user=await requireUser(request);await ensureProfile(user.id,user.name);
 const progress=(await database().query('SELECT vip_progress($1) AS progress',[user.id])).rows[0].progress;
 progress.visibilityActive=Number((await database().query(`SELECT ${commerceSchema()}.discovery_bonus($1) AS bonus`,[user.id])).rows[0].bonus)>0;
 return json({progress,requirements:TRAJECTORY_REQUIREMENTS});
}

export async function encounters(request:Request){
 const user=await requireUser(request),db=database();await ensureProfile(user.id,user.name);
 if(request.method==='GET'){
  const items=(await db.query(`SELECT e.id,e.status,e.revision,e.created_at AS "createdAt",e.confirmed_at AS "confirmedAt",
   e.confirmed_at+interval '7 days' AS "releaseAt",e.invalidation_reason AS reason,
   (e.requested_by=$1) AS "requestedByMe",u.id AS "personId",u.name,
   i.id AS "invitationId",r.id AS "reviewId",r.body AS "reviewText",r.stars,r.moderation_state AS "reviewState",r.moderation_reason AS "reviewReason",
   EXISTS(SELECT 1 FROM review_invitations oi JOIN reviews rr ON rr.invitation_id=oi.id WHERE oi.encounter_id=e.id AND oi.recipient_id<>$1) AS "otherSubmitted",
   CASE WHEN r.id IS NOT NULL THEN review_is_public(r.id) ELSE false END AS "reviewPublic"
   FROM encounters e JOIN "user" u ON u.id=CASE WHEN e.user_low=$1 THEN e.user_high ELSE e.user_low END
   LEFT JOIN review_invitations i ON i.encounter_id=e.id AND i.recipient_id=$1
   LEFT JOIN reviews r ON r.invitation_id=i.id
   WHERE $1 IN(e.user_low,e.user_high) AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=e.user_low AND b.target_id=e.user_high) OR (b.user_id=e.user_high AND b.target_id=e.user_low))
   ORDER BY e.created_at DESC,e.id LIMIT 100`,[user.id])).rows;
  const contacts=(await db.query(`SELECT u.id,u.name,identity_verified_without_exemption(u.id) AS verified FROM conversations c
   JOIN "user" u ON u.id=CASE WHEN c.user_low=$1 THEN c.user_high ELSE c.user_low END
   JOIN profiles p ON p.user_id=u.id WHERE $1 IN(c.user_low,c.user_high) AND p.suspended_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=c.user_low AND b.target_id=c.user_high) OR (b.user_id=c.user_high AND b.target_id=c.user_low))
   ORDER BY u.name,u.id LIMIT 200`,[user.id])).rows;
  const eligibility=(await db.query('SELECT identity_verified_without_exemption($1) AS verified,adventure_is_available($1) AS available',[user.id])).rows[0];
  return json({items,contacts,...eligibility});
 }
 const value=await body(request,z.discriminatedUnion('action',[
  z.object({action:z.literal('request'),id:z.uuid(),personId:z.string().min(1).max(128),nonCommercial:z.literal(true)}),
  z.object({action:z.enum(['confirm','decline','withdraw']),id:z.uuid(),revision:z.number().int().min(0),nonCommercial:z.literal(true).optional()}),
 ]));
 const client=await db.connect();
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(73190211)');
  let row;
  if(value.action==='request'){
   if(value.personId===user.id)throw new HttpError(400,'No puede confirmar un encuentro consigo mismo.');
   const pair=(await client.query('SELECT LEAST($1::text,$2::text) AS low,GREATEST($1::text,$2::text) AS high',[user.id,value.personId])).rows[0];
   const conversation=(await client.query(`SELECT c.id FROM conversations c WHERE c.user_low=$1 AND c.user_high=$2
    AND adventure_is_available($3) AND identity_verified_without_exemption($3)
    AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=$1 AND b.target_id=$2) OR (b.user_id=$2 AND b.target_id=$1))
    AND NOT EXISTS(SELECT 1 FROM profiles p WHERE p.user_id IN($1,$2) AND p.suspended_at IS NOT NULL)`,[pair.low,pair.high,user.id])).rows[0];
   if(!conversation)throw new HttpError(403,'Necesita una conversación previa, identidad verificada y disponibilidad en Aventura.');
   row=(await client.query('SELECT * FROM encounters WHERE user_low=$1 AND user_high=$2 FOR UPDATE',[pair.low,pair.high])).rows[0];
   if(row){
    if(['pending','confirmed'].includes(row.status)){await client.query('COMMIT');return json({ok:true,id:row.id});}
    throw new HttpError(409,'Ya existe una solicitud cerrada con esta persona. Si necesita revisarla, contacte con soporte.');
   }
   row=(await client.query(`INSERT INTO encounters(id,conversation_id,user_low,user_high,requested_by,low_confirmed_at,high_confirmed_at)
    VALUES($1,$2,$3,$4,$5,CASE WHEN $3=$5 THEN now() END,CASE WHEN $4=$5 THEN now() END) RETURNING *`,[value.id,conversation.id,pair.low,pair.high,user.id])).rows[0];
   await moderationNotice(client,value.personId,{eventKey:`encounter:${row.id}:request`,kind:'encounter',title:'Tiene una solicitud de confirmación de encuentro',body:'Entre a Reseñas y VIP para confirmar o rechazar, por separado, si tuvieron un encuentro no comercial. No necesita compartir detalles íntimos.',link:'/?section=profile&tab=reputation'});
  }else{
   row=(await client.query('SELECT * FROM encounters WHERE id=$1 AND $2 IN(user_low,user_high) FOR UPDATE',[value.id,user.id])).rows[0];
   if(!row)throw new HttpError(404,'Solicitud no disponible.');
   if(row.revision!==value.revision||row.status!=='pending')throw new HttpError(409,'La solicitud cambió. Actualice el estado.');
   if(value.action==='confirm'&&value.nonCommercial!==true)throw new HttpError(400,'Confirme que se trató de un encuentro no comercial.');
   if(value.action==='confirm'&&row.requested_by===user.id)throw new HttpError(403,'La otra persona debe confirmar por separado.');
   if(value.action==='withdraw'&&row.requested_by!==user.id)throw new HttpError(403,'Solo puede retirar su propia solicitud.');
   const blocked=(await client.query(`SELECT EXISTS(SELECT 1 FROM user_blocks WHERE (user_id=$1 AND target_id=$2) OR (user_id=$2 AND target_id=$1)) AS blocked`,[row.user_low,row.user_high])).rows[0].blocked;
   if(blocked)throw new HttpError(403,'Esta solicitud ya no está disponible.');
   if(value.action==='confirm'){
    const eligible=(await client.query('SELECT identity_verified_without_exemption($1) AND identity_verified_without_exemption($2) AND NOT EXISTS(SELECT 1 FROM profiles WHERE user_id IN($1,$2) AND suspended_at IS NOT NULL) AS allowed',[row.user_low,row.user_high])).rows[0].allowed;
    if(!eligible)throw new HttpError(403,'Ambas personas necesitan identidad y mayoría de edad verificadas y vigentes.');
    if(Date.now()-new Date(row.created_at).getTime()>30*86400000)throw new HttpError(409,'La solicitud venció. Contacte con soporte si necesita revisarla.');
    await client.query("UPDATE encounters SET status='confirmed',low_confirmed_at=COALESCE(low_confirmed_at,now()),high_confirmed_at=COALESCE(high_confirmed_at,now()),confirmed_at=now(),revision=revision+1 WHERE id=$1",[row.id]);
    for(const [owner,recipient] of [[row.user_low,row.user_high],[row.user_high,row.user_low]]){
     await client.query('INSERT INTO review_invitations(id,owner_id,recipient_id,encounter_id) VALUES($1,$2,$3,$4)',[crypto.randomUUID(),owner,recipient,row.id]);
     await moderationNotice(client,recipient,{eventKey:`encounter:${row.id}:confirmed:${recipient}`,kind:'encounter',title:'Ambas personas confirmaron el encuentro',body:'Ya puede dejar su reseña. Se publicará tras la moderación y cuando ambos respondan o transcurran siete días desde la confirmación.',link:'/?section=profile&tab=reputation'});
    }
   }else await client.query('UPDATE encounters SET status=$2,revision=revision+1 WHERE id=$1',[row.id,value.action==='withdraw'?'withdrawn':'declined']);
  }
  await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[user.id,'encounter.'+value.action,row.id,JSON.stringify({nonCommercial:value.action==='request'||value.nonCommercial===true})]);
  await client.query('COMMIT');return json({ok:true,id:row.id});
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
