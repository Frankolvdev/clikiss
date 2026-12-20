import {createHash} from 'node:crypto';
import {commerceEnvironment} from './commerce-environment.mjs';
export function webhookConfigurationHash(env=process.env){return createHash('sha256').update([commerceEnvironment(env),env.PAYPAL_CLIENT_ID??'',env.PAYPAL_WEBHOOK_ID??''].join(':')).digest('hex');}
export function verifiedWebhookDate(row,env=process.env){return !!env.PAYPAL_WEBHOOK_ID?.trim()&&row?.webhook_config_hash===webhookConfigurationHash(env)?row.webhook_verified_at:null;}
