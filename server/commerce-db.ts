import 'server-only';
import {Pool} from 'pg';
import {database} from './db';
import {commerceEnvironment} from '../shared/commerce-environment.mjs';
const state=globalThis as unknown as {commerceLivePool?:Pool};
export function commerceDatabase(){
 if(commerceEnvironment()!=='live')return database();
 if(!process.env.DATABASE_URL)throw Error('DATABASE_NOT_CONFIGURED');
 return state.commerceLivePool??=new Pool({connectionString:process.env.DATABASE_URL,max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,statement_timeout:15000,options:'-c search_path=commerce_live,public'});
}
