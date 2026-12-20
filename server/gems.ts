import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,json,requireUser} from './http';
import {ensureProfile} from './profiles';
import {GEM_IDS} from '../shared/gems';

export async function gems(request:Request){
 const user=await requireUser(request),db=database();
 await ensureProfile(user.id,user.name);
 if(request.method==='PUT'){
  const value=await body(request,z.object({gem:z.enum(GEM_IDS)}));
  await db.query('UPDATE profiles SET gem=$2,published=true,updated_at=now() WHERE user_id=$1',[user.id,value.gem]);
 }
 const state=(await db.query('SELECT gem,adventure_available AS requested,adventure_is_available(user_id) AS available,identity_can_publish(user_id) AS verified FROM profiles WHERE user_id=$1',[user.id])).rows[0];
 return json(state);
}
