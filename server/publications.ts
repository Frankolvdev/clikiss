import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json,requireUser} from './http';
import {declareParticipants,respondParticipation,PublicationError} from '../shared/publication-participants.mjs';
export async function publications(request:Request){
 const user=await requireUser(request),db=database();
 if(request.method==='GET'){
  const own=(await db.query(`SELECT m.id,m.mime,m.status,m.review_state,m.review_revision,m.review_reason,m.participants_declared,m.participants_revision,m.participant_count,m.created_at,media_is_public(m.id) AS publishable,
   COALESCE((SELECT json_agg(json_build_object('id',c.id,'name',u.name,'email',u.email,'status',c.status,'verified',identity_can_publish(c.user_id))) FROM content_participants c JOIN "user" u ON u.id=c.user_id WHERE c.asset_id=m.id AND c.declaration_revision=m.participants_revision),'[]') AS participants
   FROM media_assets m WHERE m.owner_id=$1 ORDER BY m.created_at DESC,m.id LIMIT 100`,[user.id])).rows;
  const invitations=(await db.query(`SELECT c.id,c.status,c.asset_id,c.identity_session_id=(SELECT session_id FROM identity_verifications WHERE user_id=$1) AS consent_valid,m.mime,m.status AS processing,m.participants_revision AS revision,u.name AS author,identity_can_publish($1) AS verified FROM content_participants c JOIN media_assets m ON m.id=c.asset_id JOIN "user" u ON u.id=m.owner_id
   WHERE c.user_id=$1 AND c.declaration_revision=m.participants_revision ORDER BY c.created_at DESC,c.id LIMIT 100`,[user.id])).rows;
  const deadline=(await db.query(`SELECT (EXTRACT(EPOCH FROM (min(k.valid_until)-now()))*1000)::double precision AS milliseconds
   FROM identity_verifications k WHERE k.status='approved' AND k.valid_until>now() AND k.user_id IN(
    SELECT $1::text UNION
    SELECT c.user_id FROM content_participants c JOIN media_assets m ON m.id=c.asset_id WHERE m.owner_id=$1 AND c.declaration_revision=m.participants_revision UNION
    SELECT m.owner_id FROM content_participants c JOIN media_assets m ON m.id=c.asset_id WHERE c.user_id=$1 AND c.declaration_revision=m.participants_revision
   )`,[user.id])).rows[0].milliseconds;
  return json({own,invitations,refreshAfterMs:deadline,verified:Boolean((await db.query('SELECT identity_can_publish($1) AS allowed',[user.id])).rows[0].allowed)});
 }
 const value=await body(request,z.discriminatedUnion('action',[
  z.object({action:z.literal('declare'),id:z.uuid(),revision:z.number().int().min(0),emails:z.array(z.email().max(254)).max(10),ownerConfirmed:z.literal(true)}),
  z.object({action:z.enum(['accept','decline','withdraw']),id:z.uuid(),revision:z.number().int().min(0),consent:z.literal(true)})
 ]));
 try{return json(value.action==='declare'?await declareParticipants(db,user.id,value.id,value.revision,value.emails):await respondParticipation(db,user.id,value.id,value.revision,value.action));}
 catch(error){if(error instanceof PublicationError)throw new HttpError(error.status,error.message);throw error;}
}
