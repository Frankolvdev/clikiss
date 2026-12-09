import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json,requireUser} from './http';
export async function notifications(request:Request){
 const user=await requireUser(request),db=database();
 if(request.method==='GET'){
  const items=(await db.query('SELECT id,kind,title,body,link,created_at,read_at FROM account_notifications WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100',[user.id])).rows;
  const unread=(await db.query('SELECT count(*)::int AS count FROM account_notifications WHERE user_id=$1 AND read_at IS NULL',[user.id])).rows[0].count;
  return json({items,unread});
 }
 const value=await body(request,z.union([z.object({id:z.uuid()}),z.object({all:z.literal(true)})]));
 if('all' in value){await db.query('UPDATE account_notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL',[user.id]);return json({ok:true});}
 if(!(await db.query('UPDATE account_notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id',[value.id,user.id])).rowCount)throw new HttpError(404,'Notificación no disponible.');
 return json({ok:true});
}
