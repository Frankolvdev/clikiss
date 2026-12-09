import 'server-only';
import {randomUUID,createHash} from 'node:crypto';
import sharp from 'sharp';
import {z} from 'zod';
import {database} from './db';
import {HttpError,json} from './http';
import {allowRequest} from './access';
import {putMedia,removeMedia,readMedia} from '../shared/media-storage.mjs';
import {identityVaultKey,sealIdentity,openIdentity} from '../shared/identity-vault.mjs';
import {manualIdentityValidity} from '../shared/manual-identity.mjs';
import {normalizeIdentityVideo} from '../shared/identity-video.mjs';
import {VERIFICATION_POLICY_VERSION} from '../shared/legal-versions.mjs';
const detailsSchema=z.object({legalName:z.string().trim().min(3).max(150),birthDate:z.iso.date(),documentType:z.enum(['national-id','passport','driver-license']),expiresOn:z.iso.date().nullable(),noExpiry:z.boolean()});
export async function submitIdentity(request:Request,userId:string,readStatus:(userId:string)=>Promise<unknown>){
 if(!await allowRequest('manual-identity-submit',userId,6,3600))throw new HttpError(429,'Demasiados envíos. Intenta más tarde.');
 if(!request.body)throw new HttpError(400,'Faltan los archivos de la solicitud.');
 const chunks:Uint8Array[]=[],reader=request.body.getReader();let length=0;
 while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>24*1024*1024){await reader.cancel();throw new HttpError(413,'El envío supera los 24 MB.');}chunks.push(part.value);}
 const form=await new Request('http://local',{method:'POST',headers:{'content-type':request.headers.get('content-type')!},body:Buffer.concat(chunks)}).formData();
 const value=z.object({id:z.uuid(),revision:z.coerce.number().int().min(0),consent:z.literal('true')}).parse(Object.fromEntries(['id','revision','consent'].map(key=>[key,form.get(key)])));
 const db=database(),row=(await db.query("SELECT * FROM identity_submissions WHERE id=$1 AND user_id=$2 AND status='draft' AND revision=$3 AND challenge_expires_at>now()",[value.id,userId,value.revision])).rows[0];
 if(!row)throw new HttpError(409,'La sesión no está disponible o venció. Actualiza el estado.');
 const partial=row.requested_parts.length>0,key=identityVaultKey(),previous=row.details_encrypted?JSON.parse(openIdentity(row.details_encrypted,`${userId}:${row.id}:details`,key).toString('utf8')):null;
 let details=previous,documentType=row.document_type;
 if(!partial||row.requested_parts.includes('details')){
  const parsed=detailsSchema.parse({legalName:form.get('legalName'),birthDate:form.get('birthDate'),documentType:form.get('documentType'),noExpiry:form.get('noExpiry')==='true',expiresOn:form.get('noExpiry')==='true'?null:form.get('expiresOn')});
  try{manualIdentityValidity(parsed.birthDate,parsed.expiresOn,parsed.noExpiry);}catch{throw new HttpError(400,'Comprueba que tienes 18 años cumplidos y que tu documento está vigente.');}
  if(partial&&parsed.documentType!==documentType)throw new HttpError(400,'Para cambiar el tipo de documento solicita una verificación nueva completa.');
  documentType=parsed.documentType;details={...previous,...parsed};
 }
 if(!details||!documentType)throw new HttpError(400,'Completa los datos de tu identificación.');
 const slots=documentType==='passport'?['front','selfie']:['front','back','selfie'],required=partial?slots.filter(slot=>row.requested_parts.includes(slot)):slots;
 for(const slot of ['front','back','selfie'])if(!required.includes(slot)&&form.has(slot))throw new HttpError(400,'Envía únicamente las partes solicitadas por el equipo.');
 const existing=(await db.query('SELECT slot,object_key FROM identity_documents WHERE submission_id=$1',[row.id])).rows;
 const prepared:{slot:string;key:string;encrypted:Buffer;mime:string}[]=[],hashes=new Set<string>();
 for(const old of existing.filter(file=>file.slot!=='selfie'&&!required.includes(file.slot))){const bytes=openIdentity(await readMedia(old.object_key),`${userId}:${row.id}:${old.slot}`,key);hashes.add(createHash('sha256').update(bytes).digest('hex'));}
 for(const slot of required){
  const file=form.get(slot);if(!(file instanceof File)||!file.size||file.size>(slot==='selfie'?8:6)*1024*1024)throw new HttpError(400,`Adjunta ${slot==='selfie'?'el video del rostro':'la foto '+slot} solicitado.`);
  const input=Buffer.from(await file.arrayBuffer());
  if(slot==='selfie'){
   let bytes:Buffer;try{bytes=await normalizeIdentityVideo(input,{minimumDuration:9.5});}catch{throw new HttpError(400,'Graba unos 10 segundos reales con ambos giros. Usa WebM o MP4, de 10 a 12 segundos y hasta 8 MB.');}
   prepared.push({slot,key:randomUUID(),encrypted:sealIdentity(bytes,`${userId}:${row.id}:${slot}`,key),mime:'video/mp4'});continue;
  }
  const magic=input[0]===255&&input[1]===216&&input[2]===255||input.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||input.subarray(0,4).toString()==='RIFF'&&input.subarray(8,12).toString()==='WEBP';
  if(!magic)throw new HttpError(400,'Usa fotos JPG, PNG o WebP.');
  let bytes:Buffer;try{const meta=await sharp(input,{limitInputPixels:25000000}).metadata();if((meta.pages??1)>1||!meta.width||!meta.height||Math.min(meta.width,meta.height)<320)throw Error('IMAGE_NOT_CLEAR');bytes=await sharp(input,{limitInputPixels:25000000}).rotate().resize({width:2200,height:2200,fit:'inside',withoutEnlargement:true}).webp({quality:90}).toBuffer();}catch{throw new HttpError(400,'Usa fotos nítidas de al menos 320 píxeles por lado, sin animación.');}
  const hash=createHash('sha256').update(bytes).digest('hex');if(hashes.has(hash))throw new HttpError(400,'No repitas la misma foto en el frente y reverso.');hashes.add(hash);prepared.push({slot,key:randomUUID(),encrypted:sealIdentity(bytes,`${userId}:${row.id}:${slot}`,key),mime:'image/webp'});
 }
 // A retained paper selfie must remain a paper selfie until the reviewer requests a video.
 const protocol=required.includes('selfie')?'guided-video-v2':previous?.captureProtocol;
 const client=await db.connect(),stored:string[]=[];let committed=false;
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['identity:'+userId]);
  const current=(await client.query('SELECT * FROM identity_submissions WHERE id=$1 AND user_id=$2 FOR UPDATE',[row.id,userId])).rows[0];
  if(!current||current.status!=='draft'||current.revision!==value.revision||current.purged_at||new Date(current.challenge_expires_at)<=new Date())throw new HttpError(409,'La solicitud cambió o venció. Actualiza su estado.');
  const present=(await client.query('SELECT slot FROM identity_documents WHERE submission_id=$1',[row.id])).rows.map(file=>file.slot);
  if(!slots.every(slot=>required.includes(slot)||present.includes(slot)))throw new HttpError(409,'Faltan evidencias anteriores. Inicia una verificación nueva.');
  for(const file of prepared){await putMedia(file.key,file.encrypted,'application/octet-stream');stored.push(file.key);await client.query('DELETE FROM identity_documents WHERE submission_id=$1 AND slot=$2',[row.id,file.slot]);await client.query('INSERT INTO identity_documents(submission_id,slot,object_key,bytes,mime) VALUES($1,$2,$3,$4,$5)',[row.id,file.slot,file.key,file.encrypted.length,file.mime]);}
  const encrypted=sealIdentity(Buffer.from(JSON.stringify({...details,captureProtocol:protocol})),`${userId}:${row.id}:details`,key);
  await client.query("UPDATE identity_submissions SET status='pending',revision=revision+1,details_encrypted=$2,document_type=$3,capture_protocol=$4,requested_parts='{}',submitted_at=now(),purge_after=now()+interval '30 days',consent_version=$5,consented_at=now() WHERE id=$1",[row.id,encrypted,documentType,protocol??row.capture_protocol,VERIFICATION_POLICY_VERSION]);
  await client.query("INSERT INTO identity_verifications(user_id,session_id,environment,status,provider) VALUES($1,$2,'live','pending','manual') ON CONFLICT(user_id) DO UPDATE SET session_id=EXCLUDED.session_id,provider='manual',environment='live',status='pending',is_adult=false,valid_until=NULL,workflow_id=NULL,launch_url=NULL,consent_at=now(),updated_at=now()",[userId,row.id]);
  await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'identity.submit',$2,$3)",[userId,row.id,JSON.stringify({provider:'manual',consentVersion:VERIFICATION_POLICY_VERSION,documentType,correctedParts:partial?row.requested_parts:null,captureProtocol:protocol})]);
  await client.query('COMMIT');committed=true;return json(await readStatus(userId),201);
 }catch(error){if(!committed){await client.query('ROLLBACK');for(const object of stored)await removeMedia(object).catch(()=>{});}throw error;}finally{client.release();}
}
