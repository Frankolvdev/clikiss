import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json,requireUser} from './http';
import {readMedia} from '../shared/media-storage.mjs';
import {openIdentity} from '../shared/identity-vault.mjs';
import {manualIdentityValidity} from '../shared/manual-identity.mjs';
import {identityInstruction} from '../shared/identity-instructions.mjs';
import {moderationNotice} from '../shared/moderation-notifications.mjs';

export async function requireIdentityReviewer(request:Request){
 const user=await requireUser(request),db=database();
 const staff=(await db.query('SELECT s.role,u."emailVerified",u."twoFactorEnabled" FROM staff_roles s JOIN "user" u ON u.id=s.user_id WHERE s.user_id=$1',[user.id])).rows[0];
 if(!staff||!['superadmin','admin','moderator'].includes(staff.role)||!staff.emailVerified||(process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'&&!staff.twoFactorEnabled))throw new HttpError(403,'Solo el equipo autorizado de verificación puede consultar identificaciones.');
 return user;
}
export async function identityEvidence(request:Request,id:string,slot:string){
 z.uuid().parse(id);z.enum(['front','back','selfie']).parse(slot);const user=await requireIdentityReviewer(request),db=database();
 const row=(await db.query('SELECT d.object_key,d.mime,s.user_id FROM identity_documents d JOIN identity_submissions s ON s.id=d.submission_id WHERE s.id=$1 AND d.slot=$2 AND s.purged_at IS NULL',[id,slot])).rows[0];
 if(!row)throw new HttpError(404,'La evidencia ya no está disponible.');
 await db.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.evidence-view',$2,$3)",[user.id,id,JSON.stringify({slot})]);
 const bytes=openIdentity(await readMedia(row.object_key),`${row.user_id}:${id}:${slot}`);
 return new Response(new Uint8Array(bytes),{headers:{'Content-Type':row.mime,'Content-Length':String(bytes.length),'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; img-src 'self'; media-src 'self'; sandbox",'Referrer-Policy':'no-referrer'}});
}
export async function identityReview(request:Request,actor:string,role:string){
 if(!['superadmin','admin','moderator'].includes(role))throw new HttpError(403,'Tu rol no permite verificar identificaciones.');
 const db=database();
 if(request.method==='GET'){
  const params=new URL(request.url).searchParams,id=params.get('id');
  if(id){z.uuid().parse(id);const row=(await db.query('SELECT s.*,u.name,u.email FROM identity_submissions s JOIN "user" u ON u.id=s.user_id WHERE s.id=$1',[id])).rows[0];
   if(!row)throw new HttpError(404,'Solicitud no disponible.');
   const details=row.details_encrypted?JSON.parse(openIdentity(row.details_encrypted,`${row.user_id}:${row.id}:details`).toString('utf8')):null;
   const documents=(await db.query('SELECT slot,mime FROM identity_documents WHERE submission_id=$1 ORDER BY slot',[id])).rows.map(d=>({slot:d.slot,mime:d.mime,url:`/api/v1/verification-documents/${id}/${d.slot}`}));
   await db.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.open',$2,'{}')",[actor,id]);
   return json({id:row.id,userId:row.user_id,name:row.name,email:row.email,status:row.status,revision:row.revision,challenge:row.challenge,instruction:identityInstruction(row.challenge,details?.captureProtocol??'guided-video-v1'),documentType:row.document_type,submittedAt:row.submitted_at,reason:row.reason,validUntil:row.valid_until,requestedParts:row.requested_parts,details,documents});
  }
  const state=z.enum(['pending','approved','rejected','resubmit','revoked','draft','seed']).parse(params.get('state')??'pending'),page=z.coerce.number().int().min(0).max(10000).parse(params.get('page')??0);
  if(state==='seed')return json((await db.query(`SELECT t.user_id AS id,u.name,u.email,
   CASE WHEN identity_can_publish(t.user_id) THEN 'approved' ELSE 'pending' END AS status,
   k.checked_at AS submitted_at,k.valid_until,NULL AS purged_at,true AS seed_fixture,identity_can_publish(t.user_id) AS verified
   FROM test_accounts t JOIN "user" u ON u.id=t.user_id LEFT JOIN identity_verifications k ON k.user_id=t.user_id
   WHERE is_seed_account(t.user_id) ORDER BY u.name,t.user_id LIMIT 25 OFFSET $1`,[page*25])).rows);
  return json((await db.query('SELECT s.id,s.status,s.revision,s.created_at,s.submitted_at,s.valid_until,s.purged_at,u.name,u.email FROM identity_submissions s JOIN "user" u ON u.id=s.user_id WHERE s.status=$1 ORDER BY s.created_at DESC,s.id LIMIT 25 OFFSET $2',[state,page*25])).rows);
 }
 const base={id:z.uuid(),revision:z.number().int().min(0),reason:z.string().trim().min(8).max(500)};
 const value=await body(request,z.discriminatedUnion('decision',[
  z.object({...base,reason:z.string().trim().max(500).optional().default('Identidad aprobada.'),decision:z.literal('approved'),birthDate:z.iso.date().optional(),expiresOn:z.iso.date().nullable().optional(),noExpiry:z.boolean().optional(),checks:z.object({documentReadable:z.literal(true),documentGenuine:z.literal(true),documentValid:z.literal(true).optional(),faceMatches:z.literal(true),challengeMatches:z.literal(true).optional(),motionMatches:z.literal(true).optional(),adultConfirmed:z.literal(true)})}),
  z.object({...base,decision:z.enum(['rejected','resubmit','revoked']),requestedParts:z.array(z.enum(['details','front','back','selfie'])).min(1).max(4).optional()})
 ]));
 const client=await db.connect();try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(73190211)');
  const current=(await client.query('SELECT s.role,u."emailVerified",u."twoFactorEnabled",p.suspended_at FROM staff_roles s JOIN "user" u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE s.user_id=$1',[actor])).rows[0];
  if(!current||!['superadmin','admin','moderator'].includes(current.role)||!current.emailVerified||current.suspended_at||(process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'&&!current.twoFactorEnabled))throw new HttpError(403,'Tus permisos cambiaron. Actualiza el panel.');
  // Lock in the same order as submission/withdrawal to serialize a review with a new request.
  const owner=(await client.query('SELECT user_id FROM identity_submissions WHERE id=$1',[value.id])).rows[0];if(!owner)throw new HttpError(404,'Solicitud no disponible.');
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['identity:'+owner.user_id]);
  const row=(await client.query('SELECT * FROM identity_submissions WHERE id=$1 FOR UPDATE',[value.id])).rows[0];
  if(row.user_id===actor)throw new HttpError(403,'Otra persona del equipo debe revisar tu identidad.');
  if(row.revision!==value.revision)throw new HttpError(409,'Otra persona modificó esta solicitud. Actualiza la lista.');
  if(value.decision==='revoked'?row.status!=='approved':row.status!=='pending')throw new HttpError(409,'La solicitud ya no está disponible para esta decisión.');
  const identity=(await client.query('SELECT session_id FROM identity_verifications WHERE user_id=$1 FOR UPDATE',[row.user_id])).rows[0];
  if(identity?.session_id!==row.id)throw new HttpError(409,'La persona tiene una solicitud más reciente.');
  let validUntil:Date|null=null;
  if(value.decision==='approved'){
   const slots=(await client.query('SELECT slot FROM identity_documents WHERE submission_id=$1',[row.id])).rows.map(d=>d.slot);
   if(row.purged_at||!row.details_encrypted||!['front','selfie',...(row.document_type==='passport'?[]:['back'])].every(slot=>slots.includes(slot)))throw new HttpError(409,'Faltan evidencias. Solicita nuevas fotos.');
   const details=JSON.parse(openIdentity(row.details_encrypted,`${row.user_id}:${row.id}:details`).toString('utf8'));
   if(['guided-video-v1','guided-video-v2'].includes(details.captureProtocol)){
    const video=(await client.query("SELECT 1 FROM identity_documents WHERE submission_id=$1 AND slot='selfie' AND mime='video/mp4'",[row.id])).rowCount;
    if(!video||!value.checks.motionMatches)throw new HttpError(400,'Revisa el video completo y confirma el movimiento solicitado antes de aprobar.');
   }else if(!value.checks.challengeMatches)throw new HttpError(400,'Esta solicitud antigua requiere comprobar el código en papel de la selfie.');
   if(value.birthDate!==undefined&&details.birthDate!==value.birthDate)throw new HttpError(400,'La fecha del documento no coincide con la declarada. Solicita una corrección.');
   const declaredExpiry=typeof details.noExpiry==='boolean';
   if(declaredExpiry&&(value.expiresOn!==undefined&&value.expiresOn!==details.expiresOn||value.noExpiry!==undefined&&value.noExpiry!==details.noExpiry))throw new HttpError(400,'El vencimiento no coincide con lo declarado. Solicita corregir Tus datos.');
   if(declaredExpiry&&!value.checks.documentValid)throw new HttpError(400,'Confirma que el vencimiento declarado coincide con el documento y que está vigente.');
   if(!declaredExpiry&&(value.birthDate===undefined||value.noExpiry===undefined))throw new HttpError(409,'Solicita corregir Tus datos para completar el vencimiento del documento.');
   try{validUntil=manualIdentityValidity(details.birthDate,declaredExpiry?details.expiresOn:value.expiresOn??null,declaredExpiry?details.noExpiry:value.noExpiry!);}catch{throw new HttpError(400,'No se puede aprobar: verifica los 18 años cumplidos y la vigencia real del documento.');}
  }
  const availableParts=row.document_type==='passport'?['details','front','selfie']:['details','front','back','selfie'];
  const requestedParts=value.decision==='resubmit'?[...new Set(value.requestedParts??availableParts)]:[];
  if(requestedParts.some(part=>!availableParts.includes(part)))throw new HttpError(400,'Selecciona únicamente las partes que corresponden a este documento.');
  await client.query("UPDATE identity_submissions SET status=$2,revision=revision+1,reviewed_by=$3,reviewed_at=now(),reason=$4,valid_until=$5,requested_parts=$6,purge_after=COALESCE($5::timestamptz,now())+interval '30 days' WHERE id=$1",[row.id,value.decision,actor,value.reason,validUntil,requestedParts]);
  await client.query("UPDATE identity_verifications SET provider='manual',status=$2,is_adult=$3,valid_until=$4,checked_at=now(),updated_at=now() WHERE user_id=$1 AND session_id=$5",[row.user_id,value.decision==='approved'?'approved':value.decision==='resubmit'?'review':'declined',value.decision==='approved',validUntil,row.id]);
  await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[actor,'identity.'+value.decision,row.id,JSON.stringify({provider:'manual',reason:value.reason,requestedParts,...(value.decision==='approved'?{checks:value.checks,validUntil:validUntil?.toISOString()}:{})})]);
  const titles:Record<string,string>={approved:'Tu identidad fue aprobada',rejected:'Tu verificación no fue aprobada',resubmit:'Necesitamos corregir tu verificación',revoked:'Tu verificación fue revocada'},title=titles[value.decision];
  const partLabels:Record<string,string>={details:'Tus datos',front:'Frente del documento',back:'Reverso del documento',selfie:'Video del rostro'};
  await moderationNotice(client,row.user_id,{eventKey:`identity:${row.id}:${row.revision}:${value.decision}`,kind:'identity-'+value.decision,title,body:value.decision==='approved'?`${title}.`:`${title}. Indicaciones del equipo: ${value.reason}${requestedParts.length?' Corrige únicamente: '+requestedParts.map(part=>partLabels[part]).join(', ')+'.':''}`});
  await client.query('COMMIT');return json({ok:true});
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
