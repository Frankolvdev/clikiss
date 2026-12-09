import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json} from './http';
import {moderationNotice} from '../shared/moderation-notifications.mjs';
import {removeMedia} from '../shared/media-storage.mjs';

export async function mediaReview(request:Request,actor:string,role:string){
 if(!['superadmin','admin','moderator'].includes(role))throw new HttpError(403,'Solo moderación puede revisar archivos.');
 const db=database();
 if(request.method==='GET'){
  const params=new URL(request.url).searchParams,state=z.enum(['pending','approved','rejected']).parse(params.get('state')??'pending'),page=z.coerce.number().int().min(0).max(10000).parse(params.get('page')??0);
  return json((await db.query(`SELECT m.id,m.owner_id,m.mime,m.status,m.review_state,m.review_revision,m.created_at,m.participants_declared,m.participant_count,has_staff_publication_exemption(m.owner_id) AS owner_exempt,participants_can_publish(m.id) AS participants_ready,m.preview_key IS NOT NULL AS has_preview,m.loop_key IS NOT NULL AS has_loop,u.name,u.email,k.session_id,k.provider='seed' AS seed_fixture,identity_can_publish(m.owner_id) AS verified,
   COALESCE((SELECT json_agg(json_build_object('id',c.id,'name',p.name,'email',p.email,'status',c.status,'session_id',v.session_id,'verified',identity_can_publish(c.user_id),'consent_valid',c.identity_session_id=v.session_id)) FROM content_participants c JOIN "user" p ON p.id=c.user_id LEFT JOIN identity_verifications v ON v.user_id=c.user_id WHERE c.asset_id=m.id AND c.declaration_revision=m.participants_revision),'[]') AS participants,
   COALESCE((SELECT json_agg(json_build_object('id',post.id,'caption',post.caption,'story',post.story)) FROM posts post WHERE post.media_id=m.id AND post.deleted_at IS NULL),'[]') AS publications
   FROM media_assets m JOIN "user" u ON u.id=m.owner_id LEFT JOIN identity_verifications k ON k.user_id=m.owner_id WHERE m.review_state=$1 ORDER BY m.created_at DESC,m.id LIMIT 25 OFFSET $2`,[state,page*25])).rows);
 }
 const value=await body(request,z.discriminatedUnion('decision',[
  z.object({decision:z.literal('approved'),id:z.uuid(),revision:z.number().int().min(0),reason:z.string().trim().max(500).optional().default('Contenido aprobado.'),evidence:z.string().trim().min(10).max(200),ownershipConfirmed:z.literal(true),legacyOwnerOnly:z.boolean().default(false),participantEvidence:z.array(z.object({id:z.uuid(),reference:z.string().trim().min(10).max(200)})).max(10).default([])}),
  z.object({decision:z.enum(['rejected','rejected-delete']),id:z.uuid(),revision:z.number().int().min(0),reason:z.string().trim().min(5).max(500)})
 ]));
 const client=await db.connect();try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(73190211)');
  const current=(await client.query(`SELECT s.role,u."emailVerified",u."twoFactorEnabled",p.suspended_at FROM staff_roles s JOIN "user" u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE s.user_id=$1`,[actor])).rows[0];
  if(!current||!['superadmin','admin','moderator'].includes(current.role)||!current.emailVerified||current.suspended_at||(process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'&&!current.twoFactorEnabled))throw new HttpError(403,'Actualiza tu acceso de moderación.');
  const asset=(await client.query('SELECT * FROM media_assets WHERE id=$1 FOR UPDATE',[value.id])).rows[0];
  if(!asset)throw new HttpError(404,'Archivo no disponible.');
  if(value.decision==='approved'&&asset.owner_id===actor&&current.role!=='superadmin')throw new HttpError(403,'Otra persona del equipo debe aprobar tus archivos. Sí puedes rechazarlos o eliminarlos.');
  if(asset.review_revision!==value.revision)throw new HttpError(409,'El archivo cambió. Actualiza la lista.');
  const identity=(await client.query('SELECT *,identity_can_publish(user_id) AS allowed,has_staff_publication_exemption(user_id) AS exempt FROM identity_verifications WHERE user_id=$1 FOR UPDATE',[asset.owner_id])).rows[0];
  if(value.decision==='approved'&&(asset.status!=='ready'||!identity?.allowed))throw new HttpError(409,'Solo pueden aprobarse archivos procesados de un titular adulto verificado.');
  const participants=(await client.query(`SELECT c.id,c.user_id,c.status,c.identity_session_id,k.session_id,identity_can_publish(c.user_id) AS verified FROM content_participants c LEFT JOIN identity_verifications k ON k.user_id=c.user_id WHERE c.asset_id=$1 AND c.declaration_revision=$2 FOR UPDATE OF c`,[asset.id,asset.participants_revision])).rows;
  if(value.decision==='approved'&&participants.some(p=>p.user_id===actor))throw new HttpError(403,'No puedes aprobar contenido en el que participas como invitado.');
  if(value.decision==='approved'&&!asset.participants_declared&&identity.exempt&&value.legacyOwnerOnly&&asset.participant_count===0&&participants.length===0){
   if((await client.query('SELECT 1 FROM content_participants WHERE asset_id=$1',[asset.id])).rowCount)throw new HttpError(409,'Este archivo tiene participantes anteriores. Actualiza su declaración.');
   await client.query('UPDATE media_assets SET participants_declared=true WHERE id=$1',[asset.id]);
  }
  if(value.decision==='approved'&&!(await client.query('SELECT participants_can_publish($1) AS allowed',[asset.id])).rows[0].allowed)throw new HttpError(409,'Falta la declaración, identidad vigente o consentimiento de alguna persona participante.');
  if(value.decision==='approved'&&(value.participantEvidence.length!==participants.length||participants.some(p=>!value.participantEvidence.some(e=>e.id===p.id))))throw new HttpError(400,'Registra la revisión de identidad de cada participante.');
  const deleting=value.decision==='rejected-delete',decision=value.decision==='approved'?'approved':'rejected';
  await client.query('UPDATE media_assets SET review_state=$2,review_session_id=$3,reviewed_by=$4,reviewed_at=now(),review_revision=review_revision+1,review_reason=$5,approved_participants_revision=CASE WHEN $2=\'approved\' THEN participants_revision ELSE NULL END WHERE id=$1',[value.id,decision,value.decision==='approved'?identity.session_id:null,actor,value.reason]);
  if(value.decision==='approved')await client.query("UPDATE posts SET expires_at=CASE WHEN story AND publication_started_at IS NULL THEN now()+interval '24 hours' ELSE expires_at END,publication_started_at=COALESCE(publication_started_at,now()) WHERE media_id=$1",[asset.id]);
  await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[actor,'media.'+value.decision,value.id,JSON.stringify({reason:value.reason,...(value.decision==='approved'?{evidence:value.evidence,ownershipConfirmed:true,legacyOwnerOnly:value.legacyOwnerOnly,staffExemption:Boolean(identity.exempt),sessionId:identity.session_id,participantEvidence:value.participantEvidence,participantsRevision:asset.participants_revision,participants:participants.map(p=>({id:p.id,userId:p.user_id,sessionId:p.identity_session_id}))}:{})})]);
  const title=deleting?'Tu contenido fue rechazado y eliminado':decision==='approved'?'Tu contenido fue aprobado':'Tu contenido fue rechazado';
  await moderationNotice(client,asset.owner_id,{eventKey:`media:${asset.id}:${asset.review_revision}:${value.decision}`,kind:'media-'+value.decision,title,body:value.decision==='approved'?`${title}.`:`${title}. Motivo del equipo: ${value.reason}`});
  const objects=[...new Set([asset.object_key,asset.preview_key,asset.loop_key,asset.id+'.preview',asset.id+'.loop'].filter(Boolean))] as string[];
  if(deleting){
   await client.query('INSERT INTO media_deletions(object_key) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING',[objects]);
   await client.query('UPDATE profiles SET avatar_id=CASE WHEN avatar_id=$1 THEN NULL ELSE avatar_id END,cover_id=CASE WHEN cover_id=$1 THEN NULL ELSE cover_id END,card_photo_id=CASE WHEN card_photo_id=$1 THEN NULL ELSE card_photo_id END WHERE avatar_id=$1 OR cover_id=$1 OR card_photo_id=$1',[asset.id]);
   await client.query('DELETE FROM reports WHERE post_id IN(SELECT id FROM posts WHERE media_id=$1)',[asset.id]);
   await client.query('DELETE FROM posts WHERE media_id=$1',[asset.id]);
   await client.query('DELETE FROM media_assets WHERE id=$1',[asset.id]);
  }
  await client.query('COMMIT');
  if(deleting)for(const key of objects){try{await removeMedia(key);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[key]);}catch{/* The persistent worker retries storage outages. */}}
  return json({ok:true,deleted:deleting});
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
