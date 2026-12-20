import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json} from './http';
import {moderationNotice} from '../shared/moderation-notifications.mjs';
export async function textReview(request:Request,actor:string,role:string){
 if(!['superadmin','admin','moderator'].includes(role))throw new HttpError(403,'Tu rol no permite moderar textos.');
 const db=database();
 if(request.method==='GET'){
  const params=new URL(request.url).searchParams,state=z.enum(['pending','approved','rejected']).parse(params.get('state')??'pending'),page=z.coerce.number().int().min(0).max(10000).parse(params.get('page')??0);
  return json((await db.query(`SELECT t.*,u.name,identity_can_publish(t.author_id) AS verified FROM (
   SELECT 'comment' AS kind,c.id,c.author_id,c.body,c.moderation_state,c.moderation_revision,c.created_at FROM comments c
   UNION ALL SELECT 'review',r.id,i.recipient_id,r.body,r.moderation_state,r.moderation_revision,r.created_at FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id
   )t JOIN "user" u ON u.id=t.author_id WHERE t.moderation_state=$1 ORDER BY t.created_at DESC,t.id LIMIT 30 OFFSET $2`,[state,page*30])).rows);
 }
 const value=await body(request,z.object({kind:z.enum(['comment','review']),id:z.uuid(),revision:z.number().int().min(0),decision:z.enum(['approved','rejected']),reason:z.string().trim().max(500).optional().default('')}).refine(value=>value.decision==='approved'||value.reason.length>=5,{path:['reason'],message:'Escribe un motivo de al menos cinco caracteres.'}));
 const table=value.kind==='comment'?'comments':'reviews',client=await db.connect();
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(73190211)');
 const current=(await client.query('SELECT s.role,u."emailVerified",u."twoFactorEnabled",p.suspended_at FROM staff_roles s JOIN "user" u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE s.user_id=$1',[actor])).rows[0];
 if(!current||!['superadmin','admin','moderator'].includes(current.role)||!current.emailVerified||current.suspended_at||(process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'&&!current.twoFactorEnabled))throw new HttpError(403,'Tus permisos cambiaron. Actualiza el panel.');
 const row=(await client.query(value.kind==='comment'?'SELECT author_id,moderation_revision FROM comments WHERE id=$1 FOR UPDATE':'SELECT i.recipient_id AS author_id,i.owner_id,i.encounter_id,r.moderation_revision FROM reviews r JOIN review_invitations i ON i.id=r.invitation_id WHERE r.id=$1 FOR UPDATE OF r',[value.id])).rows[0];
 if(row?.encounter_id&&[row.author_id,row.owner_id].includes(actor))throw new HttpError(403,'Otra persona del equipo debe moderar una reseña sobre un encuentro en el que participó.');
 if(!row)throw new HttpError(404,'Texto no disponible.');if(value.decision==='approved'&&row.author_id===actor&&current.role!=='superadmin')throw new HttpError(403,'Otra persona debe aprobar tu contenido.');if(row.moderation_revision!==value.revision)throw new HttpError(409,'El texto cambió. Actualiza la lista.');
 if(value.decision==='approved'&&!(await client.query('SELECT identity_can_publish($1) AS allowed',[row.author_id])).rows[0].allowed)throw new HttpError(409,'El autor necesita identidad y mayoría de edad verificadas.');
 await client.query(`UPDATE ${table} SET moderation_state=$2,moderation_revision=moderation_revision+1,moderation_reason=$3,moderated_by=$4 WHERE id=$1`,[value.id,value.decision,value.reason,actor]);
 if(value.kind==='review')await client.query('UPDATE reviews SET moderated_at=now() WHERE id=$1',[value.id]);
 await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[actor,'text.'+value.decision,value.id,JSON.stringify(value)]);
 const title=value.decision==='approved'?'Tu texto fue aprobado':'Tu texto fue rechazado';
 await moderationNotice(client,row.author_id,{eventKey:`text:${value.kind}:${value.id}:${value.revision}:${value.decision}`,kind:'text-'+value.decision,title,body:value.decision==='approved'?`${title}.`:`${title}. Motivo del equipo: ${value.reason}`});
 await client.query('COMMIT');return json({ok:true});
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
