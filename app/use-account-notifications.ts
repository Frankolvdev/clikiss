'use client';
import {useEffect,useState} from 'react';
import {api,send} from './api-client';
import type {ChatEvent} from './use-realtime';
export type AccountNotice={id:string;kind:string;title:string;body:string;link:string;created_at:string;read_at:string|null};
export function useAccountNotifications(userId:string|undefined){
 const [state,setState]=useState<{owner?:string;items:AccountNotice[];unread:number}>({items:[],unread:0}),[error,setError]=useState('');
 useEffect(()=>{if(!userId)return;let active=true,pending=false,queued=false,timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined;
  const refresh=async()=>{timer=undefined;if(!active)return;if(pending){queued=true;return;}pending=true;queued=false;controller=new AbortController();const timeout=setTimeout(()=>controller?.abort(),8000);try{const value=await api<{items:AccountNotice[];unread:number}>('notifications',{signal:controller.signal});if(active){setState({owner:userId,...value});setError('');}}catch{if(active)setError('No se pudieron actualizar los avisos del sistema. Vuelve a abrir la campanita para reintentar.');}finally{clearTimeout(timeout);pending=false;if(active&&queued){queued=false;timer=setTimeout(()=>void refresh(),100);}}};
  const update=()=>{if(!timer)timer=setTimeout(()=>void refresh(),100);};
  const event=(event:Event)=>{const {type}=(event as CustomEvent<ChatEvent>).detail;if(type==='notification'||type==='sync')update();};
  timer=setTimeout(()=>void refresh(),0);
  window.addEventListener('conecta-chat-event',event);window.addEventListener('clikiss-notifications-refresh',update);
  return()=>{active=false;clearTimeout(timer);controller?.abort();window.removeEventListener('conecta-chat-event',event);window.removeEventListener('clikiss-notifications-refresh',update);};
 },[userId]);
 async function read(id?:string){await send('notifications',id?{id}:{all:true});setState(old=>old.owner===userId?{...old,unread:id?Math.max(0,old.unread-(old.items.some(item=>item.id===id&&!item.read_at)?1:0)):0,items:old.items.map(item=>!id||item.id===id?{...item,read_at:item.read_at??new Date().toISOString()}:item)}:old);window.dispatchEvent(new Event('clikiss-notifications-refresh'));}
 return {...(state.owner===userId?state:{items:[],unread:0}),error,read};
}
