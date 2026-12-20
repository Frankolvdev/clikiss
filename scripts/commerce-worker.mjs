import {Pool} from 'pg';
import nextEnv from '@next/env';
import {commerceEnvironment,commerceSchema} from '../shared/commerce-environment.mjs';
import {commerceMaintenance} from '../shared/centenario-maintenance.mjs';
nextEnv.loadEnvConfig(process.cwd(),process.env.NODE_ENV!=='production');
const db=new Pool({connectionString:process.env.DATABASE_URL,max:2,options:`-c search_path=${commerceSchema()},public`});db.on('error',()=>{});
let stopped=false,wake;for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopped=true;wake?.();});
console.log(`Cartera de centenarios ${commerceEnvironment()} iniciada.`);
while(!stopped){try{await commerceMaintenance(db);}catch{/* Wait for configuration, migrations or network recovery. */}
 await new Promise(resolve=>{const timer=setTimeout(resolve,30000);wake=()=>{clearTimeout(timer);resolve();};});wake=null;
}
await db.end();
