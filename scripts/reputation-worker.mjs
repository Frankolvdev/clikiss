import {Pool} from 'pg';
import nextEnv from '@next/env';
import {refreshTrajectory,notifyReleasedReviews} from '../shared/reputation.mjs';
nextEnv.loadEnvConfig(process.cwd(),process.env.NODE_ENV!=='production');
const db=new Pool({connectionString:process.env.DATABASE_URL,max:2});db.on('error',()=>{});
let stopped=false,wake;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopped=true;wake?.();});
console.log('Revisión de trayectoria VIP iniciada.');
while(!stopped){
 try{const notices=await notifyReleasedReviews(db,100);if(await refreshTrajectory(db,100)===100||notices===100)continue;}catch{/* Wait for migrations or database recovery. */}
 await new Promise(resolve=>{const timer=setTimeout(resolve,5000);wake=()=>{clearTimeout(timer);resolve();};});wake=null;
}
await db.end();
