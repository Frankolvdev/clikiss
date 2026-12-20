export async function moderationNotice(client,userId,{eventKey,kind,title,body,link=''}){
 link||=kind.startsWith('media-')||kind.startsWith('text-')?'/?section=profile&tab=publications':'/?section=verification';
 const row=(await client.query('INSERT INTO account_notifications(user_id,event_key,kind,title,body,link) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(event_key) DO NOTHING RETURNING id',[userId,eventKey,kind,title,body,link])).rows[0];
 if(row)await client.query('INSERT INTO notification_mail_queue(notification_id) VALUES($1)',[row.id]);
 return row?.id;
}
