import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {Pool,Client} from 'pg';
import {WebSocketServer,WebSocket} from 'ws';
import nextEnv from '@next/env';
import {verifiedSessionSql} from '../shared/registration-settings.mjs';

nextEnv.loadEnvConfig(process.cwd(),process.env.NODE_ENV!=='production');
if(!process.env.DATABASE_URL||!process.env.APP_URL)throw new Error('Configura DATABASE_URL y APP_URL antes de iniciar WebSockets.');
const origin=new URL(process.env.APP_URL).origin;
const port=Number(process.env.REALTIME_PORT??3001);
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:5,connectionTimeoutMillis:5000,statement_timeout:10000});
const sockets=new Set();
const publicSockets=new Set();
const allSockets=()=>[...sockets,...publicSockets];
pool.on('error',()=>{for(const socket of allSockets())socket.close(1013,'Reconecta para sincronizar.');});
let stopping=false,listener=null,retryTimer=null;
let upgrading=0;
const notificationEvents=new Map();let notificationTimer=null;
let publicFeedTimer=null;
const server=createServer((_request,response)=>{response.writeHead(404);response.end();});
const wss=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false,handleProtocols:protocols=>protocols.has('conecta-v1')?'conecta-v1':'clikiss-public-v1'});

function send(socket,event){if(socket.readyState!==WebSocket.OPEN)return;if(socket.bufferedAmount>64*1024){socket.close(1013,'Reconecta para sincronizar.');return;}socket.send(JSON.stringify(event));}
function attach(socket,identity){
 const audience=identity?sockets:publicSockets;socket.identity=identity;socket.alive=true;audience.add(socket);
 socket.on('pong',()=>{socket.alive=true;});socket.on('error',()=>{});socket.on('close',()=>audience.delete(socket));
 // Both protocols are read-only. Authenticated writes still use the durable HTTP endpoints.
 socket.on('message',()=>socket.close(1008,'Protocolo no permitido.'));send(socket,{type:'ready'});
}
server.on('upgrade',async(request,connection,head)=>{
 connection.on('error',()=>{});
 const reject=()=>{if(!connection.destroyed){connection.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');connection.destroy();}};
 if(stopping||upgrading>=50||!['/realtime','/'].includes(request.url)||request.headers.origin!==origin||sockets.size+publicSockets.size>=2000)return reject();
 const protocols=(request.headers['sec-websocket-protocol']??'').split(',').map((item)=>item.trim());
 if(protocols.length===1&&protocols[0]==='clikiss-public-v1'){
  if(publicSockets.size>=1000)return reject();
  wss.handleUpgrade(request,connection,head,socket=>attach(socket,null));return;
 }
 const token=protocols[1];
 if(protocols.length!==2||protocols[0]!=='conecta-v1'||!/^[A-Za-z0-9_-]{43}$/.test(token??''))return reject();
 upgrading++;
 try{
  const hash=createHash('sha256').update(token).digest('hex');
  // Atomic DELETE makes each ticket single use, even on multiple realtime processes.
  const result=await pool.query(`DELETE FROM realtime_tickets t USING session s,"user" u
   WHERE t.token_hash=$1 AND t.expires_at>now() AND s.id=t.session_id AND s."expiresAt">now() AND u.id=s."userId"
   AND (u."emailVerified" OR NOT u."emailVerificationRequired")
   AND NOT EXISTS(SELECT 1 FROM profiles p WHERE p.user_id=u.id AND p.suspended_at IS NOT NULL)
   RETURNING s.id AS session_id,s."userId" AS user_id`,[hash]);
  const identity=result.rows[0];if(!identity||connection.destroyed)return reject();
  wss.handleUpgrade(request,connection,head,(socket)=>{
   attach(socket,identity);
  });
 }catch{reject();}finally{upgrading--;}
});

async function notify(notification){
 if(notification.channel==='clikiss_public_feed'){
  if(notification.payload!=='{"type":"feed"}')return;
  if(!publicFeedTimer)publicFeedTimer=setTimeout(()=>{publicFeedTimer=null;for(const socket of allSockets())send(socket,{type:'feed'});},200);
  return;
 }
 if(notification.channel==='conecta_notifications'){
  let value;try{value=JSON.parse(notification.payload);}catch{return;}
  if(!['account','notification','admin-notification','admin-notification-read'].includes(value.type))return;
  const key=value.type==='admin-notification'?value.kind:value.userId;
  if(typeof key!=='string'||key.length>128)return;
  notificationEvents.set(value.type+':'+key,value);
  if(!notificationTimer)notificationTimer=setTimeout(()=>void flushNotifications(),30);
  return;
 }
 let event;try{event=JSON.parse(notification.payload);}catch{return;}
 if(!['message','account','typing','read','call'].includes(event.type)||typeof event.conversationId!=='string')return;
 try{
  const participants=(await pool.query(`SELECT c.user_low,c.user_high FROM conversations c WHERE c.id=$1 AND
   NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=c.user_low AND b.target_id=c.user_high) OR (b.user_id=c.user_high AND b.target_id=c.user_low))`,[event.conversationId])).rows[0];
  if(!participants)return;
  const recipients=[...sockets].filter((socket)=>[participants.user_low,participants.user_high].includes(socket.identity.user_id));
  if(!recipients.length)return;
  const sessions=new Set((await pool.query(verifiedSessionSql,[recipients.map((socket)=>socket.identity.session_id)])).rows.map((row)=>row.id));
  const typing=event.type==='typing'?(await pool.query('SELECT user_id,expires_at FROM chat_typing WHERE conversation_id=$1',[event.conversationId])).rows:[];
  for(const socket of recipients){if(!sessions.has(socket.identity.session_id)){socket.close(4401,'Sesión finalizada.');continue;}const targetId=socket.identity.user_id===participants.user_low?participants.user_high:participants.user_low;send(socket,{type:event.type,targetId,...(event.type==='typing'?{until:typing.find((row)=>row.user_id===targetId)?.expires_at??null}:{})});}
 }catch{for(const socket of sockets)socket.close(1013,'Reconecta para sincronizar.');}
}

async function flushNotifications(){
 notificationTimer=null;const events=[...notificationEvents.values()];notificationEvents.clear();
 const active=[...sockets];if(!active.length)return;
 try{
  const sessions=new Set((await pool.query(verifiedSessionSql,[active.map(socket=>socket.identity.session_id)])).rows.map(row=>row.id));
  const staff=(await pool.query(`SELECT s.user_id,s.role FROM staff_roles s JOIN "user" u ON u.id=s.user_id LEFT JOIN profiles p ON p.user_id=s.user_id WHERE s.user_id=ANY($1::text[]) AND u."emailVerified" AND p.suspended_at IS NULL AND (NOT $2::boolean OR u."twoFactorEnabled")`,[active.map(socket=>socket.identity.user_id),process.env.NODE_ENV==='production'&&process.env.ENFORCE_STAFF_2FA!=='false'])).rows;
  const roles=new Map(staff.map(row=>[row.user_id,row.role]));
  const kinds=events.filter(event=>event.type==='admin-notification').map(event=>event.kind);
  const types=kinds.length?(await pool.query('SELECT kind,roles FROM backoffice_notification_types WHERE kind=ANY($1::text[])',[kinds])).rows:[];
  const audience=new Map(types.map(row=>[row.kind,row.roles]));
  for(const socket of active){
   const delivered=new Set();
   if(!sessions.has(socket.identity.session_id)){socket.close(4401,'Sesión finalizada.');continue;}
   for(const event of events){
    const account=['account','notification'].includes(event.type)&&event.userId===socket.identity.user_id;
    const admin=event.type==='admin-notification'&&audience.get(event.kind)?.includes(roles.get(socket.identity.user_id))||event.type==='admin-notification-read'&&event.userId===socket.identity.user_id&&roles.has(socket.identity.user_id);
    if(!account&&!admin)continue;
    const type=account?event.type:'admin-notification';
    if(delivered.has(type))continue;delivered.add(type);send(socket,{type});
   }
  }
 }catch{for(const socket of active)socket.close(1013,'Reconecta para sincronizar.');}
}

async function listen(){
 if(stopping)return;
 const client=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});listener=client;
 let failed=false;
 const disconnected=()=>{
  if(failed||stopping)return;failed=true;void client.end().catch(()=>{});
  for(const socket of allSockets())socket.close(1013,'Reconecta para sincronizar.');
  retryTimer=setTimeout(()=>void listen(),2000);
 };
 client.on('error',disconnected);client.on('end',disconnected);client.on('notification',(event)=>void notify(event));
 try{await client.connect();await client.query('LISTEN conecta_chat');await client.query('LISTEN conecta_notifications');await client.query('LISTEN clikiss_public_feed');if(stopping)return;for(const socket of sockets)send(socket,{type:'sync'});for(const socket of publicSockets)send(socket,{type:'feed'});}
 catch{disconnected();}
}
const heartbeat=setInterval(async()=>{
 try{
  const active=[...sockets];
  const sessions=new Set(active.length?(await pool.query(verifiedSessionSql,[active.map((socket)=>socket.identity.session_id)])).rows.map((row)=>row.id):[]);
  for(const socket of active){if(!sessions.has(socket.identity.session_id)){socket.close(4401,'Sesión finalizada.');continue;}if(!socket.alive){socket.terminate();continue;}socket.alive=false;socket.ping();}
  for(const socket of publicSockets){if(!socket.alive){socket.terminate();continue;}socket.alive=false;socket.ping();}
 }catch{for(const socket of allSockets())socket.close(1013,'Reconecta para sincronizar.');}
},20000);

server.listen(port,process.env.REALTIME_HOST??'127.0.0.1',()=>console.log(`Chat WebSocket disponible en el puerto ${port}.`));
void listen();
async function shutdown(){if(stopping)return;stopping=true;clearInterval(heartbeat);clearTimeout(retryTimer);clearTimeout(notificationTimer);clearTimeout(publicFeedTimer);for(const socket of allSockets())socket.close(1001,'Servidor reiniciándose.');server.close();wss.close();await listener?.end().catch(()=>{});await pool.end();process.exit(0);}
process.on('SIGINT',()=>void shutdown());process.on('SIGTERM',()=>void shutdown());
