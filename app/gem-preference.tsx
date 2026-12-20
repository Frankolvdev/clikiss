'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ShieldCheck,X} from 'lucide-react';
import {api} from './api-client';
import GemArt from './gem-art';
import GemSelector from './gem-selector';
import {gemDetails,type Gem} from '../shared/gems';
import type {ChatEvent} from './use-realtime';

type State={gem:Gem|null;requested:boolean;available:boolean;verified:boolean};
export default function GemPreference({showCard=true}:{showCard?:boolean}){
 const [state,setState]=useState<State|null>(null),[editing,setEditing]=useState(false),[draft,setDraft]=useState<Gem|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const mounted=useRef(false),saving=useRef(false),request=useRef<AbortController|null>(null),previous=useRef<State|null>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 const open=useCallback(()=>{setDraft(previous.current?.gem??null);setEditing(true);setNotice('');if(previous.current)setError('');},[]);
 useEffect(()=>{window.addEventListener('clikiss-open-gem',open);return()=>window.removeEventListener('clikiss-open-gem',open);},[open]);
 useEffect(()=>{const element=dialog.current;if(!element)return;if(editing&&!element.open)element.showModal();else if(!editing&&element.open)element.close();},[editing]);
 const accept=useCallback((next:State)=>{
  const old=previous.current;previous.current=next;setState(next);setDraft(current=>current??next.gem);
  if(!old||old.gem!==next.gem||old.available!==next.available)window.dispatchEvent(new CustomEvent('clikiss-gem-updated',{detail:{gem:next.gem,available:next.available}}));
 },[]);
 const refresh=useCallback(async()=>{
  if(saving.current)return;
  request.current?.abort();const controller=new AbortController();request.current=controller;const timeout=setTimeout(()=>controller.abort(),8000);
  try{const next=await api<State>('gems',{background:true,signal:controller.signal});if(mounted.current&&request.current===controller){accept(next);setError('');}}
  catch{if(mounted.current&&request.current===controller)setError('No pudimos consultar su gema. Puede volver a intentarlo.');}
  finally{clearTimeout(timeout);}
 },[accept]);
 useEffect(()=>{
  mounted.current=true;const timer=setTimeout(()=>void refresh(),0);
  const update=()=>{if(!document.hidden)void refresh();};
  const realtime=(event:Event)=>{const value=(event as CustomEvent<ChatEvent>).detail;if(['notification','sync','account'].includes(value.type))update();};
  window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);window.addEventListener('clikiss-adult-confirmed',update);window.addEventListener('conecta-chat-event',realtime);
  return()=>{mounted.current=false;clearTimeout(timer);request.current?.abort();window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);window.removeEventListener('clikiss-adult-confirmed',update);window.removeEventListener('conecta-chat-event',realtime);};
 },[refresh]);
 async function save(){
  if(!draft||saving.current)return;
  saving.current=true;request.current?.abort();const controller=new AbortController();request.current=controller;const timeout=setTimeout(()=>controller.abort(),10000);setBusy(true);setError('');setNotice('');
  try{const next=await api<State>('gems',{method:'PUT',body:JSON.stringify({gem:draft}),signal:controller.signal});if(!mounted.current)return;accept(next);setEditing(false);const message=next.requested&&!next.available?'Ojo de tigre guardado. Aventura se activará al aprobar su verificación.':'Su gema quedó actualizada.';setNotice(message);window.dispatchEvent(new CustomEvent('clikiss-gem-saved',{detail:{message}}));}
  catch{if(mounted.current)setError('No pudimos guardar su gema. Revise la conexión e inténtelo de nuevo.');}
  finally{clearTimeout(timeout);saving.current=false;if(mounted.current)setBusy(false);}
 }
 return <>{showCard&&<section className="gem-preference" aria-labelledby="gem-preference-title" aria-busy={busy}><div className="gem-preference-heading"><span className="gem-preference-portrait" aria-hidden="true">{state?.gem?<GemArt gem={state.gem} size="hero"/>:<span className="gem-empty-art">✦</span>}</span><div className="gem-preference-copy"><span className="gem-eyebrow">MI GEMA ACTUAL</span><h2 id="gem-preference-title">{gemDetails(state?.gem)?.name??'Elija su gema'}</h2><span className="gem-current-tagline">{gemDetails(state?.gem)?.tagline??'Su intención, a su manera'}</span></div>{state&&<button className="gem-edit-button" type="button" onClick={open}>{state.gem?'Cambiar gema':'Elegir mi gema'}</button>}</div>
 {state?<><p>{gemDetails(state.gem)?.description??'Elija qué busca en esta etapa. Puede cambiar de intención cuando quiera.'}</p>{state.gem==='tiger-eye'&&<p className="gem-availability" role="status">{state.available?'Disponible en Aventura · Puede recibir mensajes directos sin esperar un match.':'Pendiente de verificación · Su preferencia está guardada; todavía no está disponible en Aventura.'}</p>}
 {state.gem==='tiger-eye'&&!state.verified&&<div className="gem-verification-note"><ShieldCheck size={20}/><p>Para aparecer en Aventura verificamos su identidad y mayoría de edad.</p><button type="button" disabled={busy} onClick={()=>window.dispatchEvent(new Event('clikiss-open-verification'))}>Ir a verificar</button></div>}</>:!error&&<p role="status">Consultando su gema…</p>}
 {notice&&<p role="status">{notice}</p>}{error&&!editing&&<div role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={()=>void refresh()}>Reintentar consulta</button></div>}</section>}
 <dialog ref={dialog} className="gem-dialog" aria-labelledby="gem-dialog-title" aria-describedby="gem-dialog-description" onCancel={event=>{event.preventDefault();if(!saving.current)setEditing(false);}} onClick={event=>{if(event.target===event.currentTarget&&!saving.current)setEditing(false);}}>
 {editing&&<><header className="gem-dialog-header"><div><span className="gem-eyebrow">SU INTENCIÓN PUEDE CAMBIAR</span><h2 id="gem-dialog-title">Elija su gema actual</h2></div><button type="button" className="gem-dialog-close" disabled={busy} aria-label="Cerrar selector de gemas" onClick={()=>setEditing(false)}><X size={21}/></button></header><p id="gem-dialog-description">¿Qué le gustaría encontrar ahora? Cambiar su gema es gratis.</p>
 {state?.gem&&<div className="gem-dialog-current"><GemArt gem={state.gem} size="large"/><span><small>Su gema actual</small><strong>{gemDetails(state.gem)?.name}</strong></span></div>}
 <form noValidate onSubmit={event=>{event.preventDefault();void save();}} aria-busy={busy}>
 {state?<><GemSelector value={draft} onChange={setDraft} disabled={busy}/>{state.gem==='tiger-eye'&&draft&&draft!=='tiger-eye'&&<p className="gem-dialog-note">Al guardar otra gema dejará de estar disponible en Aventura. Sus conversaciones se conservan.</p>}{draft==='tiger-eye'&&!state.verified&&<div className="gem-verification-note"><ShieldCheck size={20}/><p>Su elección se guardará. Para activar Aventura debe completar la verificación de identidad y mayoría de edad.</p></div>}</>:!error&&<p role="status">Consultando su gema…</p>}
 {error&&<div role="alert"><p>{error}</p>{!state&&<button type="button" onClick={()=>void refresh()}>Reintentar consulta</button>}</div>}
 <footer className="gem-dialog-footer"><button type="button" disabled={busy} onClick={()=>setEditing(false)}>Cancelar</button><button className="gem-save-button" type="submit" disabled={busy||!draft||!state}>{busy?'Guardando…':'Guardar gema'}</button></footer></form></>}
 </dialog></>;
}
