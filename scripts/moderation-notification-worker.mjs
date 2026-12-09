import {Pool} from 'pg';
import nextEnv from '@next/env';
import {deliverModerationMail} from '../shared/moderation-mail.mjs';
import {removeMedia} from '../shared/media-storage.mjs';
nextEnv.loadEnvConfig(process.cwd(),process.env.NODE_ENV!=='production');
const db=new Pool({connectionString:process.env.DATABASE_URL,max:2});db.on('error',()=>{});let stopped=false,wake;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopped=true;wake?.();});
console.log('Notificaciones de moderación y eliminación de archivos iniciadas.');
while(!stopped){
 try{
  for(const row of (await db.query('SELECT object_key FROM media_deletions WHERE NOT identity_evidence ORDER BY created_at LIMIT 30')).rows){try{await removeMedia(row.object_key);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[row.object_key]);}catch{/* Retry a private storage outage. */}}
  if(await deliverModerationMail(db))continue;
 }catch{/* Retry after a database restart or pending migration. */}
 await new Promise(resolve=>{const timer=setTimeout(resolve,2000);wake=()=>{clearTimeout(timer);resolve();};});wake=null;
}
await db.end();
