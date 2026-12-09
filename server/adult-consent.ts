import 'server-only';
import {z} from 'zod';
import {database} from './db';
import {body,HttpError,json,viewer} from './http';
import {ADULT_POLICY_VERSION,ADULT_POLICY_TEXT} from '../shared/adult-consent.mjs';
export async function adultConsent(request:Request){
 const user=await viewer(request);if(!user)throw new HttpError(401,'Inicia sesión para continuar.');
 const db=database();
 if(request.method==='GET')return json({accepted:Boolean((await db.query('SELECT 1 FROM adult_consents WHERE user_id=$1 AND policy_version=$2',[user.id,ADULT_POLICY_VERSION])).rowCount),version:ADULT_POLICY_VERSION,text:ADULT_POLICY_TEXT});
 await body(request,z.object({adult:z.literal(true),acceptTerms:z.literal(true),version:z.literal(ADULT_POLICY_VERSION)}));
 const client=await db.connect();try{await client.query('BEGIN');
 const saved=await client.query('INSERT INTO adult_consents(user_id,policy_version) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET policy_version=EXCLUDED.policy_version,accepted_at=now() WHERE adult_consents.policy_version<>EXCLUDED.policy_version RETURNING user_id',[user.id,ADULT_POLICY_VERSION]);
 if(saved.rowCount)await client.query("INSERT INTO audit_events(actor_id,action,target_id,details) VALUES($1,'adult.accept',$1,$2)",[user.id,JSON.stringify({version:ADULT_POLICY_VERSION})]);
 await client.query('COMMIT');return json({accepted:true});
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
