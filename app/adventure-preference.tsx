"use client";
import {useCallback,useEffect,useRef,useState} from 'react';
import {ShieldCheck,Sparkles} from 'lucide-react';
import {api} from './api-client';
import './adventure-preference.css';
type State={requested:boolean;available:boolean;verified:boolean};
export default function AdventurePreference(){
 const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const active=useRef(false),request=useRef<AbortController|null>(null),saving=useRef(false);
 const lastState=useRef<State|null>(null);
 const accept=useCallback((next:State)=>{const previous=lastState.current;lastState.current=next;setState(next);if(previous&&previous.available!==next.available)window.dispatchEvent(new CustomEvent('clikiss-adventure-updated',{detail:{available:next.available}}));},[]);
 const refresh=useCallback(async()=>{
  if(saving.current)return;
  request.current?.abort();const controller=new AbortController();request.current=controller;const timeout=setTimeout(()=>controller.abort(),8000);
  try{const next=await api<State>('adventure',{background:true,signal:controller.signal});if(active.current&&request.current===controller){accept(next);setError('');}}
  catch{if(active.current&&request.current===controller)setError('No pudimos consultar tu preferencia. Vuelve a intentarlo.');}
  finally{clearTimeout(timeout);}
 },[accept]);
 useEffect(()=>{
  active.current=true;const initial=setTimeout(()=>void refresh(),0),update=()=>{if(document.visibilityState==='visible')void refresh();};
  const timer=setInterval(update,15000);window.addEventListener('focus',update);window.addEventListener('clikiss-adult-confirmed',update);
  return()=>{active.current=false;clearTimeout(initial);clearInterval(timer);request.current?.abort();window.removeEventListener('focus',update);window.removeEventListener('clikiss-adult-confirmed',update);};
 },[refresh]);
 async function change(requested:boolean){
  if(saving.current)return;saving.current=true;request.current?.abort();setBusy(true);setNotice('');setError('');
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);request.current=controller;
  try{const next=await api<State>('adventure',{method:'PUT',body:JSON.stringify({requested}),signal:controller.signal});if(!active.current)return;accept(next);setNotice(next.available?'Ya estás disponible en Aventura.':next.requested?'Preferencia guardada. Aventura se activará al aprobar tu verificación.':'Aventura está desactivada.');}
  catch{if(active.current)setError('No pudimos guardar el cambio. Comprueba tu conexión e inténtalo de nuevo.');}
  finally{clearTimeout(timeout);saving.current=false;if(active.current)setBusy(false);}
 }
 return <section className={`adventure-preference ${state?.available?'is-active':''}`} aria-labelledby="adventure-preference-title" aria-busy={busy}>
  <div className="adventure-preference-heading"><span className="adventure-preference-icon"><Sparkles size={25}/></span><div><span className="adventure-preference-eyebrow">TÚ ELIGES CÓMO CONECTAR</span><h2 id="adventure-preference-title">Tu lugar en Aventura</h2></div><span className="adventure-preference-status">{state?state.available?'Disponible':state.requested?'Pendiente de verificación':'Desactivada':'Consultando…'}</span></div>
  <p>Aparece en Aventura y recibe mensajes directos, sin esperar un match.</p>
  {state&&<><label className="adventure-preference-toggle"><span><strong>{state.requested?'Quiero estar en Aventura':'Activar mi disponibilidad'}</strong><small>{state.available?'Tu perfil ya puede aparecer en esta modalidad.':state.requested?'Tu elección está guardada. Se activará automáticamente cuando se apruebe tu verificación.':'Puedes elegirlo ahora. Solo estarás disponible con tu identidad y mayoría de edad verificadas.'}</small></span><input type="checkbox" role="switch" aria-label="Quiero estar en Aventura" checked={state.requested} disabled={busy} onChange={event=>void change(event.target.checked)}/></label>
  {!state.verified&&<div className="adventure-verification-note"><ShieldCheck size={19}/><p>Primero verificamos tu identidad y que tienes 18 años o más. Elegir Aventura no sustituye esa revisión.</p><button type="button" disabled={busy} onClick={()=>window.dispatchEvent(new Event('clikiss-open-verification'))}>Ir a verificar</button></div>}</>}
  {busy&&<p role="status">Guardando preferencia…</p>}{notice&&<p role="status">{notice}</p>}{error&&<div role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={()=>void refresh()}>Actualizar estado de Aventura</button></div>}
 </section>;
}
