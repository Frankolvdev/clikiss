import 'server-only';
import {randomUUID,randomBytes} from 'node:crypto';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json,requireUser} from './http';
import {allowRequest} from './access';
import {identityVaultKey,openIdentity} from '../shared/identity-vault.mjs';
import {submitIdentity} from './identity-submit';
import {VERIFICATION_POLICY_VERSION} from '../shared/legal-versions.mjs';

function configured(){try{identityVaultKey();return true;}catch{return false;}}
export async function requireVerifiedPublisher(userId:string){
 if((await database().query('SELECT has_staff_publication_exemption($1) AS exempt',[userId])).rows[0].exempt)return;
 if(!configured())throw new HttpError(503,'La recepción privada de identificaciones no está disponible. Intenta más tarde.');
 if(!(await database().query('SELECT identity_can_publish($1) AS allowed',[userId])).rows[0].allowed)throw new HttpError(403,'Antes de publicar, verifica tu identidad y mayoría de edad en Mi perfil.');
}
async function status(userId:string){
 const db=database(),record=(await db.query('SELECT status,valid_until,identity_can_publish(user_id) AS allowed FROM identity_verifications WHERE user_id=$1',[userId])).rows[0];
 const submission=(await db.query('SELECT id,status,revision,challenge,challenge_expires_at,document_type,reason,purged_at,requested_parts,capture_protocol,details_encrypted FROM identity_submissions WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[userId])).rows[0];
 const files=(await db.query("SELECT count(*) FILTER(WHERE review_state='pending')::int AS pending,count(*) FILTER(WHERE review_state='rejected')::int AS rejected FROM media_assets WHERE owner_id=$1",[userId])).rows[0];
 const exempt=Boolean((await db.query('SELECT has_staff_publication_exemption($1) AS exempt',[userId])).rows[0].exempt);
 const prefill=submission?.status==='draft'&&submission.requested_parts.length&&submission.details_encrypted?JSON.parse(openIdentity(submission.details_encrypted,`${userId}:${submission.id}:details`).toString('utf8')):null;
 return {exempt,configured:configured(),approved:Boolean(record?.allowed),status:record?.allowed?'approved':submission?.status==='approved'?'expired':submission?.status??'not-started',validUntil:record?.valid_until??null,files,submission:submission?{id:submission.id,status:submission.status,revision:submission.revision,challenge:submission.status==='draft'?submission.challenge:null,expiresAt:submission.challenge_expires_at,reason:submission.reason,documentType:submission.document_type,requestedParts:submission.requested_parts,captureProtocol:submission.capture_protocol,prefill}:null};
}
async function adultConsent(userId:string){if(!(await database().query("SELECT 1 FROM adult_consents WHERE user_id=$1 AND policy_version='adult-terms-2026-v1'",[userId])).rowCount)throw new HttpError(403,'Confirma tu mayoría de edad y acepta los términos antes de verificar tu identidad.');}
export async function identity(request:Request){
 const user=await requireUser(request),db=database();if(request.method==='GET')return json(await status(user.id));
 await adultConsent(user.id);
 if(!configured())throw new HttpError(503,'La recepción privada de identificaciones todavía no está configurada.');
 if(request.headers.get('content-type')?.startsWith('multipart/form-data'))return submitIdentity(request,user.id,status);
 const value=await body(request,z.discriminatedUnion('action',[z.object({action:z.literal('start'),consent:z.literal(true)}),z.object({action:z.literal('withdraw'),id:z.uuid(),revision:z.number().int().min(0)})]));
 if(!await allowRequest('manual-identity-'+value.action,user.id,6,3600))throw new HttpError(429,'Espera antes de iniciar otra solicitud.');
 const client=await db.connect();try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['identity:'+user.id]);
  if(value.action==='withdraw'){
   const row=(await client.query('SELECT * FROM identity_submissions WHERE id=$1 AND user_id=$2 FOR UPDATE',[value.id,user.id])).rows[0];
   if(!row)throw new HttpError(404,'Solicitud no disponible.');if(row.revision!==value.revision)throw new HttpError(409,'La solicitud cambió. Actualiza el estado.');
   await client.query("UPDATE identity_submissions SET status='revoked',revision=revision+1,reason='Solicitud retirada por su titular.',details_encrypted=NULL,purged_at=now(),purge_after=now() WHERE id=$1",[row.id]);
   await client.query('DELETE FROM identity_documents WHERE submission_id=$1',[row.id]);
   await client.query("UPDATE identity_verifications SET status='declined',is_adult=false,valid_until=NULL,updated_at=now() WHERE user_id=$1 AND session_id=$2",[user.id,row.id]);
   await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.withdraw',$2,$3)",[user.id,row.id,JSON.stringify({provider:'manual'})]);
  }else{
   const open=(await client.query("SELECT * FROM identity_submissions WHERE user_id=$1 AND status IN ('draft','pending') FOR UPDATE",[user.id])).rows[0];
   if(open?.status==='pending'||open?.status==='draft'&&new Date(open.challenge_expires_at)>new Date()){await client.query('COMMIT');return json(await status(user.id));}
   if((await client.query('SELECT identity_can_publish($1) AS allowed',[user.id])).rows[0].allowed)throw new HttpError(409,'Tu identidad ya está verificada y vigente.');
   const correction=(await client.query("SELECT * FROM identity_submissions WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE",[user.id])).rows[0];
   if(!open&&correction?.status==='resubmit'&&correction.requested_parts.length&&!correction.purged_at&&correction.details_encrypted&&new Date(correction.purge_after)>new Date()){
    await client.query("UPDATE identity_submissions SET status='draft',revision=revision+1,challenge_expires_at=now()+interval '24 hours',purge_after=now()+interval '1 day',consent_version=$2,consented_at=now() WHERE id=$1",[correction.id,VERIFICATION_POLICY_VERSION]);
    await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.correction-start',$2,$3)",[user.id,correction.id,JSON.stringify({parts:correction.requested_parts,consentVersion:VERIFICATION_POLICY_VERSION})]);await client.query('COMMIT');return json(await status(user.id));
   }
   if(open)await client.query("UPDATE identity_submissions SET status='resubmit',revision=revision+1,reason='La sesión de captura venció.' WHERE id=$1",[open.id]);
   const id=randomUUID();await client.query("INSERT INTO identity_submissions(id,user_id,challenge,challenge_expires_at,capture_protocol,consent_version,consented_at) VALUES($1,$2,$3,now()+interval '24 hours','guided-video-v2',$4,now())",[id,user.id,'CLIKISS-'+randomBytes(4).toString('hex').toUpperCase(),VERIFICATION_POLICY_VERSION]);
   await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.start',$2,$3)",[user.id,id,JSON.stringify({provider:'manual',consentVersion:VERIFICATION_POLICY_VERSION})]);
  }
  await client.query('COMMIT');return json(await status(user.id));
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
