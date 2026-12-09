import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json} from './http';
const eventId=z.string().regex(/^[1-9]\d{0,18}$/).refine(value=>BigInt(value)<=BigInt('9223372036854775807'),'Identificador inválido.');

// The caller must pass through admin()'s role, email and two-factor guards.
export async function backofficeNotifications(request:Request,userId:string,role:string){
 const db=database();
 const visible=`FROM backoffice_notifications n JOIN backoffice_notification_types t ON t.kind=n.kind WHERE $1=ANY(t.roles) AND (n.actor_id IS NULL OR NOT is_seed_account(n.actor_id))`;
 if(request.method==='GET'){
  const params=new URL(request.url).searchParams,before=eventId.optional().parse(params.get('before')??undefined);
  const items=(await db.query(`SELECT n.id::text,n.kind,t.title,t.body,t.section,u.name AS actor_name,n.created_at,r.read_at FROM backoffice_notifications n JOIN backoffice_notification_types t ON t.kind=n.kind LEFT JOIN "user" u ON u.id=n.actor_id LEFT JOIN backoffice_notification_reads r ON r.notification_id=n.id AND r.user_id=$2 WHERE $1=ANY(t.roles) AND (n.actor_id IS NULL OR NOT is_seed_account(n.actor_id)) AND ($3::bigint IS NULL OR n.id<$3::bigint) ORDER BY n.id DESC LIMIT 31`,[role,userId,before??null])).rows;
  const counts=(await db.query(`SELECT count(*) FILTER(WHERE NOT EXISTS(SELECT 1 FROM backoffice_notification_reads r WHERE r.notification_id=n.id AND r.user_id=$2))::int AS unread,max(n.id)::text AS watermark ${visible}`,[role,userId])).rows[0];
  return json({...counts,items:items.slice(0,30),next:items.length>30?items[29].id:null});
 }
 const value=await body(request,z.union([z.object({id:eventId}),z.object({through:eventId})]));
 const result=await db.query(`INSERT INTO backoffice_notification_reads(user_id,notification_id) SELECT $2,n.id ${visible} AND ${'id' in value?'n.id=$3::bigint':'n.id<=$3::bigint'} ON CONFLICT DO NOTHING`,[role,userId,'id' in value?value.id:value.through]);
 if('id' in value&&!result.rowCount){const exists=await db.query(`SELECT 1 ${visible} AND n.id=$2::bigint`,[role,value.id]);if(!exists.rowCount)throw new HttpError(404,'Notificación no disponible.');}
 return json({ok:true});
}
