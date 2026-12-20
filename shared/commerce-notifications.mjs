import {moderationNotice as notice} from './moderation-notifications.mjs';
export async function moderationNotice(client,userId,value){
 const schema=(await client.query('SELECT current_schema() AS schema')).rows[0].schema;
 if(schema==='commerce_live'&&!(await client.query('SELECT 1 FROM public."user" WHERE id=$1',[userId])).rowCount)return;
 return notice(client,userId,{...value,eventKey:(schema==='commerce_live'?'commerce-live:':'')+value.eventKey});
}
