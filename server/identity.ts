import 'server-only';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import sharp from 'sharp';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json,requireUser} from './http';
import {allowRequest} from './access';
import {putMedia,removeMedia} from '../shared/media-storage.mjs';
import {identityVaultKey,sealIdentity} from '../shared/identity-vault.mjs';
import {adultOn} from '../shared/manual-identity.mjs';
import {normalizeIdentityVideo} from '../shared/identity-video.mjs';

function configured(){try{identityVaultKey();return true;}catch{return false;}}
export async function requireVerifiedPublisher(userId:string){
 if((await database().query('SELECT has_staff_publication_exemption($1) AS exempt',[userId])).rows[0].exempt)return;
 if(!configured())throw new HttpError(503,'La recepción privada de identificaciones no está disponible. Intenta más tarde.');
 if(!(await database().query('SELECT identity_can_publish($1) AS allowed',[userId])).rows[0].allowed)throw new HttpError(403,'Antes de publicar, verifica tu identidad y mayoría de edad en Mi perfil.');
}
async function status(userId:string){
 const db=database(),record=(await db.query('SELECT status,valid_until,identity_can_publish(user_id) AS allowed FROM identity_verifications WHERE user_id=$1',[userId])).rows[0];
 const submission=(await db.query('SELECT id,status,revision,challenge,challenge_expires_at,document_type,reason,purged_at FROM identity_submissions WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1',[userId])).rows[0];
 const files=(await db.query("SELECT count(*) FILTER(WHERE review_state='pending')::int AS pending,count(*) FILTER(WHERE review_state='rejected')::int AS rejected FROM media_assets WHERE owner_id=$1",[userId])).rows[0];
 const exempt=Boolean((await db.query('SELECT has_staff_publication_exemption($1) AS exempt',[userId])).rows[0].exempt);
 return {exempt,configured:configured(),approved:Boolean(record?.allowed),status:record?.allowed?'approved':submission?.status==='approved'?'expired':submission?.status??'not-started',validUntil:record?.valid_until??null,files,submission:submission?{id:submission.id,status:submission.status,revision:submission.revision,challenge:submission.status==='draft'?submission.challenge:null,expiresAt:submission.challenge_expires_at,reason:submission.reason,documentType:submission.document_type}:null};
}
async function adultConsent(userId:string){if(!(await database().query("SELECT 1 FROM adult_consents WHERE user_id=$1 AND policy_version='adult-terms-2026-v1'",[userId])).rowCount)throw new HttpError(403,'Confirma tu mayoría de edad y acepta los términos antes de verificar tu identidad.');}
export async function identity(request:Request){
 const user=await requireUser(request),db=database();if(request.method==='GET')return json(await status(user.id));
 await adultConsent(user.id);
 if(!configured())throw new HttpError(503,'La recepción privada de identificaciones todavía no está configurada.');
 if(request.headers.get('content-type')?.startsWith('multipart/form-data'))return submit(request,user.id);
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
   if(open)await client.query("UPDATE identity_submissions SET status='resubmit',revision=revision+1,reason='La sesión de captura venció.' WHERE id=$1",[open.id]);
   const id=randomUUID();await client.query("INSERT INTO identity_submissions(id,user_id,challenge,challenge_expires_at) VALUES($1,$2,$3,now()+interval '24 hours')",[id,user.id,'CLIKISS-'+randomBytes(4).toString('hex').toUpperCase()]);
   await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.start',$2,$3)",[user.id,id,JSON.stringify({provider:'manual',consentVersion:'manual-identity-v1'})]);
  }
  await client.query('COMMIT');return json(await status(user.id));
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
async function submit(request:Request,userId:string){
 if(!await allowRequest('manual-identity-submit',userId,6,3600))throw new HttpError(429,'Demasiados envíos. Intenta más tarde.');
 if(!request.body)throw new HttpError(400,'Faltan los archivos de la solicitud.');
 const chunks:Uint8Array[]=[],reader=request.body.getReader();let length=0;
 while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>24*1024*1024){await reader.cancel();throw new HttpError(413,'El envío supera los 24 MB.');}chunks.push(part.value);}
 const form=await new Request('http://local',{method:'POST',headers:{'content-type':request.headers.get('content-type')!},body:Buffer.concat(chunks)}).formData();
 const value=z.object({id:z.uuid(),revision:z.coerce.number().int().min(0),legalName:z.string().trim().min(3).max(150),birthDate:z.iso.date(),documentType:z.enum(['national-id','passport','driver-license']),consent:z.literal('true')}).parse(Object.fromEntries(['id','revision','legalName','birthDate','documentType','consent'].map(key=>[key,form.get(key)])));
 if(!adultOn(value.birthDate))throw new HttpError(400,'Solo pueden verificarse personas de 18 años cumplidos o más.');
 const active=(await database().query("SELECT 1 FROM identity_submissions WHERE id=$1 AND user_id=$2 AND status='draft' AND revision=$3 AND challenge_expires_at>now()",[value.id,userId,value.revision])).rowCount;
 if(!active)throw new HttpError(409,'La sesión no está disponible o venció. Actualiza el estado o prepara una solicitud nueva.');
 const key=identityVaultKey(),prepared:{slot:string;key:string;encrypted:Buffer;mime:string}[]=[],hashes=new Set<string>();
 for(const slot of value.documentType==='passport'?['front','selfie']:['front','back','selfie']){
  const file=form.get(slot);if(!(file instanceof File)||!file.size||file.size>(slot==='selfie'?8:6)*1024*1024)throw new HttpError(400,'Adjunta las fotos del documento (hasta 6 MB) y el video del rostro (hasta 8 MB).');
  const input=Buffer.from(await file.arrayBuffer());
  if(slot==='selfie'){
   let bytes:Buffer;try{bytes=await normalizeIdentityVideo(input);}catch{throw new HttpError(400,'Graba un video claro de tu rostro de 5 a 12 segundos, en WebM o MP4 y de hasta 8 MB.');}
   prepared.push({slot,key:randomUUID(),encrypted:sealIdentity(bytes,`${userId}:${value.id}:${slot}`,key),mime:'video/mp4'});continue;
  }
  const magic=input[0]===255&&input[1]===216&&input[2]===255||input.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||input.subarray(0,4).toString()==='RIFF'&&input.subarray(8,12).toString()==='WEBP';
  if(!magic)throw new HttpError(400,'Usa fotos JPG, PNG o WebP; no se aceptan PDF ni otros archivos.');
  let bytes:Buffer;try{const meta=await sharp(input,{limitInputPixels:25000000}).metadata();if((meta.pages??1)>1||!meta.width||!meta.height||Math.min(meta.width,meta.height)<320)throw Error('IMAGE_NOT_CLEAR');bytes=await sharp(input,{limitInputPixels:25000000}).rotate().resize({width:2200,height:2200,fit:'inside',withoutEnlargement:true}).webp({quality:90}).toBuffer();}catch{throw new HttpError(400,'Usa fotos nítidas de al menos 320 píxeles por lado, sin animación.');}
  const hash=createHash('sha256').update(bytes).digest('hex');if(hashes.has(hash))throw new HttpError(400,'Cada foto debe mostrar la evidencia correspondiente; no repitas la misma imagen.');hashes.add(hash);
  prepared.push({slot,key:randomUUID(),encrypted:sealIdentity(bytes,`${userId}:${value.id}:${slot}`,key),mime:'image/webp'});
 }
 const client=await database().connect(),stored:string[]=[];let committed=false;
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['identity:'+userId]);
  const row=(await client.query('SELECT * FROM identity_submissions WHERE id=$1 AND user_id=$2 FOR UPDATE',[value.id,userId])).rows[0];
  if(!row||row.status!=='draft'||row.revision!==value.revision)throw new HttpError(409,'Prepara una solicitud nueva o actualiza su estado.');
  if(new Date(row.challenge_expires_at)<=new Date())throw new HttpError(409,'La sesión venció. Prepara una solicitud nueva.');
  for(const file of prepared){await putMedia(file.key,file.encrypted,'application/octet-stream');stored.push(file.key);await client.query('INSERT INTO identity_documents(submission_id,slot,object_key,bytes,mime) VALUES($1,$2,$3,$4,$5)',[row.id,file.slot,file.key,file.encrypted.length,file.mime]);}
  const details=sealIdentity(Buffer.from(JSON.stringify({legalName:value.legalName,birthDate:value.birthDate,captureProtocol:'guided-video-v1'})),`${userId}:${row.id}:details`,key);
  await client.query("UPDATE identity_submissions SET status='pending',revision=revision+1,details_encrypted=$2,document_type=$3,submitted_at=now(),purge_after=now()+interval '30 days' WHERE id=$1",[row.id,details,value.documentType]);
  await client.query(`INSERT INTO identity_verifications(user_id,session_id,environment,status,provider) VALUES($1,$2,'live','pending','manual') ON CONFLICT(user_id) DO UPDATE SET session_id=EXCLUDED.session_id,provider='manual',environment='live',status='pending',is_adult=false,valid_until=NULL,workflow_id=NULL,launch_url=NULL,consent_at=now(),updated_at=now()`,[userId,row.id]);
  await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.submit',$2,$3)",[userId,row.id,JSON.stringify({provider:'manual',consentVersion:'manual-identity-v1',documentType:value.documentType})]);
  await client.query('COMMIT');committed=true;return json(await status(userId),201);
 }catch(error){if(!committed){await client.query('ROLLBACK');for(const object of stored)await removeMedia(object).catch(()=>{});}throw error;}finally{client.release();}
}
