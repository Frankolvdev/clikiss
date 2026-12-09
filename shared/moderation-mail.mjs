import nodemailer from 'nodemailer';
import {platformName,platformMailFrom} from './platform-brand.mjs';
function transport(){
 const host=process.env.SMTP_HOST??(process.env.NODE_ENV==='production'?undefined:'127.0.0.1');if(!host)throw Error('SMTP_NOT_CONFIGURED');
 const local=['localhost','127.0.0.1'].includes(host);if(!local&&!process.env.MAIL_FROM)throw Error('MAIL_FROM_NOT_CONFIGURED');
 return nodemailer.createTransport({host,port:Number(process.env.SMTP_PORT??1025),secure:process.env.SMTP_SECURE==='true',...(!local&&process.env.SMTP_SECURE!=='true'?{requireTLS:true}:{}),...(process.env.SMTP_USER?{auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD??''}}:{}),connectionTimeout:10000,socketTimeout:15000});
}
export async function deliverModerationMail(db,{notificationId=null,sendMail=null}={}){
 const client=await db.connect();let job;
 try{
  await client.query('BEGIN');
  const row=(await client.query(`SELECT q.notification_id FROM notification_mail_queue q WHERE ($1::uuid IS NULL OR q.notification_id=$1)
   AND ((q.status='pending' AND q.next_attempt_at<=now()) OR (q.status='processing' AND q.locked_at<now()-interval '5 minutes'))
   ORDER BY q.next_attempt_at FOR UPDATE SKIP LOCKED LIMIT 1`,[notificationId])).rows[0];
  if(!row){await client.query('COMMIT');return false;}
  await client.query("UPDATE notification_mail_queue SET status='processing',attempts=attempts+1,locked_at=now() WHERE notification_id=$1",[row.notification_id]);
  job=(await client.query('SELECT n.*,u.email,u."emailVerified",COALESCE(p.synthetic,false) AS synthetic,q.attempts FROM account_notifications n JOIN "user" u ON u.id=n.user_id LEFT JOIN profiles p ON p.user_id=u.id JOIN notification_mail_queue q ON q.notification_id=n.id WHERE n.id=$1',[row.notification_id])).rows[0];
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 if(!job)return true;
 const testAddress=/\.test$/i.test(job.email)&&!sendMail&&!['localhost','127.0.0.1'].includes(process.env.SMTP_HOST??'127.0.0.1');
 if(job.synthetic||!job.emailVerified||testAddress){await db.query("UPDATE notification_mail_queue SET status='skipped',last_error=$2,locked_at=NULL WHERE notification_id=$1",[job.id,job.synthetic?'SYNTHETIC_ACCOUNT':testAddress?'TEST_ADDRESS':'EMAIL_NOT_VERIFIED']);return true;}
 try{
  const origin=new URL(process.env.APP_URL??'http://localhost:3000'),link=new URL(job.link,origin);if(link.origin!==origin.origin)throw Error('INVALID_NOTIFICATION_LINK');
  const name=await platformName(db);
  const message={from:platformMailFrom(name),to:job.email,subject:`${name}: ${job.title}`,messageId:`<moderation-${job.id}@${origin.hostname}>`,text:`${job.title}\n\n${job.body}\n\nConsulta el resultado en tu cuenta:\n${link.href}\n\n${name}`};
  if(sendMail)await sendMail(message);else await transport().sendMail(message);
  await db.query("UPDATE notification_mail_queue SET status='sent',sent_at=now(),locked_at=NULL,last_error=NULL WHERE notification_id=$1",[job.id]);
 }catch{
  await db.query("UPDATE notification_mail_queue SET status=CASE WHEN attempts>=8 THEN 'failed' ELSE 'pending' END,next_attempt_at=now()+make_interval(secs=>LEAST(3600,30*power(2,LEAST(attempts,7)))::int),locked_at=NULL,last_error='DELIVERY_FAILED' WHERE notification_id=$1",[job.id]);
 }
 return true;
}
