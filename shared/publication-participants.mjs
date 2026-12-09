import {randomUUID} from 'node:crypto';
export class PublicationError extends Error{constructor(status,message){super(message);this.status=status;}}
export const PARTICIPATION_VERSION='publication-consent-v1';
export async function declareParticipants(db,actor,assetId,revision,emails){
 const client=await db.connect();try{
  await client.query('BEGIN');const asset=(await client.query('SELECT * FROM media_assets WHERE id=$1 FOR UPDATE',[assetId])).rows[0];
  if(!asset||asset.owner_id!==actor)throw new PublicationError(404,'Archivo no disponible.');
  if(asset.review_revision!==revision)throw new PublicationError(409,'El archivo cambió. Actualiza la lista.');
  if(!(await client.query('SELECT identity_can_publish($1) AS allowed',[actor])).rows[0].allowed)throw new PublicationError(403,'Verifica tu identidad y confirma tu mayoría de edad antes de publicar.');
  const normalized=[...new Set(emails.map(email=>email.trim().toLowerCase()))];
  if(normalized.length>10)throw new PublicationError(400,'Puedes declarar hasta diez participantes adicionales.');
  const users=normalized.length?(await client.query('SELECT id FROM "user" WHERE lower(email)=ANY($1::text[])',[normalized])).rows:[];
  if(users.length!==normalized.length)throw new PublicationError(400,'Todas las personas deben crear primero su cuenta en CliKiss. Comprueba sus correos.');
  if(users.some(user=>user.id===actor))throw new PublicationError(400,'Tu participación ya está incluida como autor.');
  const ids=users.map(user=>user.id);
  if(ids.length&&(await client.query('SELECT 1 FROM user_blocks WHERE (user_id=$1 AND target_id=ANY($2::text[])) OR (target_id=$1 AND user_id=ANY($2::text[]))',[actor,ids])).rowCount)throw new PublicationError(403,'No puedes invitar a alguna de estas cuentas.');
  const next=asset.participants_revision+1;
  // Preserve old evidence in audit; renewed declarations always require new consent.
  await client.query("UPDATE content_participants SET status='withdrawn' WHERE asset_id=$1",[assetId]);
  for(const user of users)await client.query(`INSERT INTO content_participants(id,asset_id,user_id,declaration_revision) VALUES($1,$2,$3,$4)
   ON CONFLICT(asset_id,user_id) DO UPDATE SET declaration_revision=EXCLUDED.declaration_revision,status='pending',identity_session_id=NULL,consent_version=NULL,responded_at=NULL`,[randomUUID(),assetId,user.id,next]);
  await client.query("UPDATE media_assets SET participants_declared=true,participant_count=$2,participants_revision=$3,approved_participants_revision=NULL,review_state='pending',review_reason=NULL,review_revision=review_revision+1 WHERE id=$1",[assetId,users.length,next]);
  await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'publication.declare',$2,$3)",[actor,assetId,JSON.stringify({revision:next,participantIds:ids,ownerAttestation:true,version:PARTICIPATION_VERSION})]);
  await client.query('COMMIT');return {ok:true};
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
export async function respondParticipation(db,actor,id,revision,action){
 const client=await db.connect();try{
  await client.query('BEGIN');const invitation=(await client.query('SELECT asset_id FROM content_participants WHERE id=$1 AND user_id=$2',[id,actor])).rows[0];
  if(!invitation)throw new PublicationError(404,'Invitación no disponible.');
  const asset=(await client.query('SELECT * FROM media_assets WHERE id=$1 FOR UPDATE',[invitation.asset_id])).rows[0];
  const current=(await client.query('SELECT * FROM content_participants WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!asset||current.declaration_revision!==asset.participants_revision||revision!==asset.participants_revision)throw new PublicationError(409,'La declaración cambió. Actualiza la invitación.');
  const identity=(await client.query('SELECT *,identity_can_publish(user_id) AS allowed FROM identity_verifications WHERE user_id=$1 FOR UPDATE',[actor])).rows[0];
  if(action==='accept'&&!identity?.allowed)throw new PublicationError(403,'Antes de aceptar debes verificar tu identidad y mayoría de edad.');
  const status=action==='accept'?'accepted':action==='decline'?'declined':'withdrawn';
  await client.query('UPDATE content_participants SET status=$2,identity_session_id=$3,consent_version=$4,responded_at=now() WHERE id=$1',[id,status,action==='accept'?identity.session_id:null,PARTICIPATION_VERSION]);
  await client.query("UPDATE media_assets SET review_state='pending',approved_participants_revision=NULL,review_revision=review_revision+1 WHERE id=$1",[asset.id]);
  await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)",[actor,'publication.'+status,asset.id,JSON.stringify({invitationId:id,revision,sessionId:action==='accept'?identity.session_id:null,version:PARTICIPATION_VERSION})]);
  await client.query('COMMIT');return {ok:true};
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
