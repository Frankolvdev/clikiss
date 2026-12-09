import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import nodemailer from 'nodemailer';
import nextEnv from '@next/env';
import {platformMailFrom,platformName} from '../shared/platform-brand.mjs';
import {deliverModerationMail} from '../shared/moderation-mail.mjs';
import {registrationSettings,saveRegistrationSettings} from '../shared/registration-settings.mjs';
nextEnv.loadEnvConfig(process.cwd(),true);
test('mail sender replaces old display names while preserving the configured mailbox',()=>{
 for(const old of ['Conecta <cuentas@example.test>','"Conecta" <cuentas@example.test>','cuentas@example.test'])assert.deepEqual(platformMailFrom('Clikiss',old),{name:'Clikiss',address:'cuentas@example.test'});
 assert.throws(()=>platformMailFrom('Clikiss','a@example.test,b@example.test'));
 assert.throws(()=>platformMailFrom('Clikiss','a@example.test\r\nBcc: b@example.test'));
 assert.throws(()=>platformMailFrom('Clikiss\nInjected','a@example.test'));
});
test('configured branding is persistent, authorized and used when queued moderation mail is delivered',async()=>{
 if(!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local database only.');
 const root=new Pool({connectionString:process.env.DATABASE_URL}),schema='brand_test_'+randomUUID().replaceAll('-','');await root.query(`CREATE SCHEMA ${schema}`);
 const db=new Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema},public`}),oldFrom=process.env.MAIL_FROM,transport=nodemailer.createTransport({streamTransport:true,buffer:true,newline:'unix'});process.env.MAIL_FROM='Conecta <cuentas@example.test>';
 try{
  await db.query('CREATE TABLE "user"(id text PRIMARY KEY,name text,email text,"emailVerified" boolean); CREATE TABLE profiles(user_id text,synthetic boolean); CREATE TABLE staff_roles(user_id text PRIMARY KEY,role text); CREATE TABLE audit_events(actor_id text,action text,target_id text,details jsonb)');
  for(const file of ['015_registration_settings.sql','035_platform_name.sql','029_moderation_notifications.sql'])await db.query(await readFile(new URL('../db/migrations/'+file,import.meta.url),'utf8'));
  await db.query("INSERT INTO \"user\" VALUES('admin','QA admin','admin@example.test',true),('moderator','QA moderator','mod@example.test',true),('owner','QA owner','owner@example.test',true); INSERT INTO profiles VALUES('owner',false); INSERT INTO staff_roles VALUES('admin','admin'),('moderator','moderator')");
  assert.equal(await platformName(db),'Clikiss');assert.equal((await registrationSettings(db)).platformName,'Clikiss');
  async function queued(){const id=randomUUID();await db.query("INSERT INTO account_notifications(id,user_id,event_key,kind,title,body,link) VALUES($1,'owner',$2,'media-rejected-delete','Tu contenido fue rechazado y eliminado','QA moderation reason','/?verification=return')",[id,randomUUID()]);await db.query('INSERT INTO notification_mail_queue(notification_id) VALUES($1)',[id]);return id;}
  const initial=await queued();let message,mime;const capture=async value=>{message=value;mime=(await transport.sendMail(value)).message.toString();};await deliverModerationMail(db,{notificationId:initial,sendMail:capture});assert.deepEqual(message.from,{name:'Clikiss',address:'cuentas@example.test'});assert.equal(message.subject,'Clikiss: Tu contenido fue rechazado y eliminado');assert(message.text.endsWith('\nClikiss'));assert.match(mime,/From: Clikiss <cuentas@example.test>/);assert(!mime.includes('Conecta'));
  const pending=await queued();await assert.rejects(saveRegistrationSettings(db,'moderator',true,0,'Other brand'),error=>error.status===403);await assert.rejects(saveRegistrationSettings(db,'admin',true,0,'Bad\nName'),error=>error.status===400);
  const changed=await saveRegistrationSettings(db,'admin',true,0,'Marca de prueba');assert.equal(changed.platformName,'Marca de prueba');assert.equal(changed.requireEmailVerification,true);await assert.rejects(saveRegistrationSettings(db,'admin',true,0,'Stale'),error=>error.status===409);
  await deliverModerationMail(db,{notificationId:pending,sendMail:capture});assert.equal(message.from.name,'Marca de prueba');assert.equal(message.from.address,'cuentas@example.test');assert(message.subject.startsWith('Marca de prueba:'));assert(message.text.endsWith('\nMarca de prueba'));assert.equal((await db.query('SELECT status FROM notification_mail_queue WHERE notification_id=$1',[pending])).rows[0].status,'sent');
 }finally{if(oldFrom===undefined)delete process.env.MAIL_FROM;else process.env.MAIL_FROM=oldFrom;transport.close();await db.end();await root.query(`DROP SCHEMA ${schema} CASCADE`);await root.end();}
});
