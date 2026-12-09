import 'server-only';
import {database} from './db';
import {viewer} from './http';

export async function authDestination(request:Request):Promise<'/'|'/admin'>{
 const user=await viewer(request);
 if(!user)return '/';
 return (await database().query('SELECT 1 FROM staff_roles WHERE user_id=$1',[user.id])).rowCount?'/admin':'/';
}
