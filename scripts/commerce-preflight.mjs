import {Pool} from 'pg';
import nextEnv from '@next/env';
import {commerceReadiness,commerceSchema,commerceEnvironment,COMMERCE_TERMS_VERSION} from '../shared/commerce-environment.mjs';
import {PayPalRestClient} from '../shared/paypal-sandbox.mjs';
import {verifiedWebhookDate} from '../shared/commerce-evidence.mjs';
nextEnv.loadEnvConfig(process.cwd(),process.env.NODE_ENV!=='production');
const state=commerceReadiness(),strict=process.argv.includes('--live'),schema=commerceSchema();
const db=new Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,options:`-c search_path=${schema},public`});
const report={environment:state.environment,paymentsEnabled:state.paymentsEnabled,missing:state.missing,termsVersion:COMMERCE_TERMS_VERSION,databaseReady:false,webhookVerified:false,authentication:null};
try{
 const tables=['wallets','wallet_movements','centenario_orders','visibility_settings','commerce_acceptances','commerce_launch_checks'];
 for(const table of tables){if(!(await db.query('SELECT to_regclass($1) AS name',[schema+'.'+table])).rows[0].name)throw Error('COMMERCE_MIGRATIONS_REQUIRED');}
 report.databaseReady=true;report.webhookVerified=!!verifiedWebhookDate((await db.query('SELECT * FROM commerce_launch_checks WHERE id')).rows[0]);
 if(process.argv.includes('--authenticate')){if(strict&&!state.paymentsEnabled)throw Error('LIVE_CONFIGURATION_INCOMPLETE');await new PayPalRestClient().token();report.authentication='accepted';}
 if(strict&&(commerceEnvironment()!=='live'||!state.paymentsEnabled))process.exitCode=1;
 console.log(JSON.stringify(report,null,2));
}catch(error){console.error(JSON.stringify({...report,error:error.code??error.message}));process.exitCode=1;}finally{await db.end();}
