import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json} from './http';
import {moderationNotice} from '../shared/moderation-notifications.mjs';

export async function reputationAdmin(request:Request,actor:string,role:string){
 if(!['superadmin','admin','moderator'].includes(role))throw new HttpError(403,'Su rol no permite revisar la trayectoria.');
 const db=database();
 if(request.method==='GET'){
  const params=new URL(request.url).searchParams,q=(params.get('q')??'').slice(0,100),page=z.coerce.number().int().min(0).max(10000).parse(params.get('page')??0);
  const users=(await db.query(`SELECT u.id,u.name,u.email,vip_progress(u.id) AS progress,COALESCE(v.active,false) AS restricted,COALESCE(v.revision,0) AS revision,v.reason
   FROM "user" u JOIN profiles p ON p.user_id=u.id LEFT JOIN vip_restrictions v ON v.user_id=u.id
   WHERE NOT p.synthetic AND (u.name ILIKE $1 OR u.email ILIKE $1) ORDER BY u."createdAt" DESC,u.id LIMIT 30 OFFSET $2`,['%'+q+'%',page*30])).rows;
  const items=(await db.query(`SELECT e.id,e.status,e.revision,e.created_at,lo.name AS low_name,hi.name AS high_name,e.invalidation_reason,
   (SELECT count(*)::int FROM review_invitations i JOIN reviews r ON r.invitation_id=i.id WHERE i.encounter_id=e.id) AS reviews
   FROM encounters e JOIN "user" lo ON lo.id=e.user_low JOIN "user" hi ON hi.id=e.user_high
   WHERE lo.name ILIKE $1 OR hi.name ILIKE $1 ORDER BY e.created_at DESC,e.id LIMIT 30 OFFSET $2`,['%'+q+'%',page*30])).rows;
  return json({users,encounters:items});
 }
 const value=await body(request,z.discriminatedUnion('action',[
  z.object({action:z.enum(['restrict','restore']),userId:z.string().min(1).max(128),revision:z.number().int().min(0),reason:z.string().trim().min(8).max(500)}),
  z.object({action:z.enum(['invalidate','restore-encounter']),id:z.uuid(),revision:z.number().int().min(0),reason:z.string().trim().min(8).max(500)}),
 ]));
 const client=await db.connect();
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(73190211)');
  const staff=(await client.query('SELECT s.role,u."emailVerified",u."twoFactorEnabled",p.suspended_at FROM staff_roles s JOIN "user" u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=u.id WHERE s.user_id=$1',[actor])).rows[0];
  if(!staff||!['superadmin','admin','moderator'].includes(staff.role)||!staff.emailVerified||staff.suspended_at||(process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'&&!staff.twoFactorEnabled))throw new HttpError(403,'Sus permisos cambiaron. Actualice el panel.');
  let target:string;
  if('userId' in value){
   target=value.userId;if(target===actor)throw new HttpError(403,'Otra persona debe revisar su trayectoria.');
   if(!(await client.query('SELECT 1 FROM profiles WHERE user_id=$1',[target])).rowCount)throw new HttpError(404,'Perfil no disponible.');
   const old=(await client.query('SELECT revision FROM vip_restrictions WHERE user_id=$1 FOR UPDATE',[target])).rows[0];
   if((old?.revision??0)!==value.revision)throw new HttpError(409,'La restricción cambió. Actualice el panel.');
   await client.query('INSERT INTO vip_restrictions(user_id,active,reason,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET active=EXCLUDED.active,reason=EXCLUDED.reason,updated_by=EXCLUDED.updated_by,updated_at=now(),revision=vip_restrictions.revision+1',[target,value.action==='restrict',value.reason,actor]);
   await moderationNotice(client,target,{eventKey:`vip-restriction:${target}:${value.revision+1}`,kind:'trajectory',title:value.action==='restrict'?'Su trayectoria VIP requiere revisión':'La restricción de trayectoria fue retirada',body:value.reason+' El nivel se calcula según los requisitos vigentes.',link:'/?section=profile&tab=reputation'});
  }else{
   target=value.id;const row=(await client.query('SELECT * FROM encounters WHERE id=$1 FOR UPDATE',[target])).rows[0];
   if(!row)throw new HttpError(404,'Encuentro no disponible.');if([row.user_low,row.user_high].includes(actor))throw new HttpError(403,'Otra persona debe revisar un encuentro en el que participó.');
   if(row.revision!==value.revision)throw new HttpError(409,'El encuentro cambió. Actualice el panel.');
   if(value.action==='restore-encounter'&&(row.status!=='invalidated'||!row.low_confirmed_at||!row.high_confirmed_at))throw new HttpError(409,'Este encuentro no puede restaurarse.');
   if(value.action==='invalidate'&&row.status!=='confirmed')throw new HttpError(409,'Solo puede invalidar un encuentro confirmado.');
   await client.query('UPDATE encounters SET status=$2,invalidation_reason=$3,reviewed_by=$4,revision=revision+1 WHERE id=$1',[target,value.action==='invalidate'?'invalidated':'confirmed',value.action==='invalidate'?value.reason:null,actor]);
   for(const id of [row.user_low,row.user_high])await moderationNotice(client,id,{eventKey:`encounter-review:${target}:${row.revision+1}:${id}`,kind:'encounter',title:value.action==='invalidate'?'Un encuentro declarado fue invalidado':'Un encuentro declarado fue restaurado',body:value.reason+' Las reseñas y el nivel se recalcularán según las reglas vigentes.',link:'/?section=profile&tab=reputation'});
  }
  await client.query('INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,$2,$3,$4)',[actor,'reputation.'+value.action,target,JSON.stringify({reason:value.reason})]);
  await client.query('COMMIT');return json({ok:true});
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
