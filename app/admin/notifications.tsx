"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import {Bell,CheckCheck,RefreshCw} from 'lucide-react';
import {api,send} from '../api-client';
import type {ChatEvent} from '../use-realtime';
import './notifications.css';
type Item={id:string;kind:string;title:string;body:string;section:string;actor_name:string|null;created_at:string;read_at:string|null};
type Inbox={items:Item[];unread:number;watermark:string|null;next:string|null};
export default function BackofficeNotifications({onNavigate,connectionStatus='connected'}:{onNavigate:(section:string)=>void;connectionStatus?:'connecting'|'connected'|'offline'}){
 const [inbox,setInbox]=useState<Inbox>({items:[],unread:0,watermark:null,next:null}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const details=useRef<HTMLDetailsElement>(null),request=useRef<AbortController|null>(null);
 const pending=useRef(false),queued=useRef(false),eventTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const load=useCallback(async(before?:string)=>{
  request.current?.abort();const controller=new AbortController();request.current=controller;
  const timeout=setTimeout(()=>controller.abort(),8000);pending.current=true;setBusy(true);
  try{const value=await api<Inbox>('admin/notifications'+(before?'?before='+before:''),{background:true,signal:controller.signal});if(controller!==request.current)return;setInbox(previous=>before?{...value,items:[...previous.items,...value.items.filter(item=>!previous.items.some(old=>old.id===item.id))]}:value);setError('');}
  catch{if(controller===request.current)setError('No pudimos actualizar los avisos. Intenta de nuevo.');}
  finally{clearTimeout(timeout);if(controller===request.current){pending.current=false;setBusy(false);if(queued.current){queued.current=false;window.dispatchEvent(new Event('clikiss-backoffice-refresh'));}}}
 },[]);
 useEffect(()=>{
  const initial=setTimeout(()=>void load(),0);
  const refresh=(event:Event)=>{if(event.type==='conecta-chat-event'){const {type}=(event as CustomEvent<ChatEvent>).detail;if(type!=='admin-notification'&&type!=='sync')return;}if(pending.current){queued.current=true;return;}if(!eventTimer.current)eventTimer.current=setTimeout(()=>{eventTimer.current=undefined;void load();},100);};
  window.addEventListener('conecta-chat-event',refresh);
  window.addEventListener('clikiss-backoffice-refresh',refresh);
  const close=(event:PointerEvent)=>{if(details.current&&!details.current.contains(event.target as Node))details.current.open=false;};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&details.current?.open){details.current.open=false;details.current.querySelector('summary')?.focus();}};
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',escape);
  return()=>{clearTimeout(initial);clearTimeout(eventTimer.current);request.current?.abort();request.current=null;window.removeEventListener('conecta-chat-event',refresh);window.removeEventListener('clikiss-backoffice-refresh',refresh);document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape);};
 },[load]);
 async function mark(item?:Item){
  if(!item&&!inbox.watermark)return;
  setBusy(true);
  try{await send('admin/notifications',item?{id:item.id}:{through:inbox.watermark});await load();return true;}
  catch{setError('No pudimos marcar los avisos como leídos.');return false;}
  finally{setBusy(false);}
 }
 return <details className="backoffice-notifications" ref={details} onToggle={event=>{if(event.currentTarget.open)void load();}}>
  <summary aria-label={`Notificaciones del equipo: ${inbox.unread} sin leer`}><Bell size={19}/>{inbox.unread>0&&<span className="backoffice-notification-count">{inbox.unread>99?'99+':inbox.unread}</span>}</summary>
  <section className="backoffice-inbox" aria-label="Notificaciones del equipo" aria-busy={busy}>
   <header><div><strong>Notificaciones</strong><small>{inbox.unread} sin leer</small></div><button type="button" aria-label="Actualizar notificaciones" disabled={busy} onClick={()=>void load()}><RefreshCw size={16}/></button></header>
   <div className="backoffice-inbox-actions"><button type="button" disabled={busy||!inbox.unread} onClick={()=>void mark()}><CheckCheck size={15}/>Marcar todas como leídas</button></div>
   {connectionStatus!=='connected'&&<p role="status">{connectionStatus==='connecting'?'Conectando avisos en tiempo real…':'Reconectando avisos. Se actualizarán al recuperar la conexión; también puedes pulsar Actualizar.'}</p>}
   {error&&<p role="alert">{error}</p>}{busy&&<p role="status">Actualizando notificaciones…</p>}
   {!busy&&!inbox.items.length&&!error&&<p>No hay notificaciones por ahora.</p>}
   <ul>{inbox.items.map(item=><li key={item.id} className={item.read_at?'':'is-unread'}><button type="button" disabled={busy} onClick={async()=>{if(!item.read_at&&!await mark(item))return;if(details.current)details.current.open=false;onNavigate(item.section);}}><strong>{item.title}</strong><span>{item.body}</span>{item.actor_name&&<span>Usuario: {item.actor_name}</span>}<time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString('es-MX',{dateStyle:'medium',timeStyle:'short'})}</time>{!item.read_at&&<small>Sin leer</small>}</button></li>)}</ul>
   {inbox.next&&<button className="backoffice-load-more" disabled={busy} onClick={()=>void load(inbox.next!)}>Ver anteriores</button>}
  </section>
 </details>;
}
