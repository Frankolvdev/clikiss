import {Pool} from 'pg';
import nextEnv from '@next/env';
import {purgeIdentityEvidence} from '../shared/identity-retention.mjs';
import {removeMedia} from '../shared/media-storage.mjs';
nextEnv.loadEnvConfig(process.cwd(),process.env.NODE_ENV!=='production');
const db=new Pool({connectionString:process.env.DATABASE_URL,max:2,connectionTimeoutMillis:5000});
let stopped=false,wake;const stop=()=>{stopped=true;wake?.();};process.on('SIGTERM',stop);process.on('SIGINT',stop);
console.log('Retención privada de identificaciones iniciada.');
while(!stopped){
 try{await purgeIdentityEvidence(db);for(const row of (await db.query('SELECT object_key FROM media_deletions WHERE identity_evidence ORDER BY created_at LIMIT 100')).rows){await removeMedia(row.object_key);await db.query('DELETE FROM media_deletions WHERE object_key=$1',[row.object_key]);}}
 catch{/* Retry without exposing document data, keys or storage paths. */}
 if(!stopped)await new Promise(resolve=>{const timer=setTimeout(resolve,60000);wake=()=>{clearTimeout(timer);resolve();};});
}
await db.end();
