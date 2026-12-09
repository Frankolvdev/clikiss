'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {ShieldCheck} from 'lucide-react';
import {api,ApiError} from './api-client';
import {ADULT_POLICY_VERSION,ADULT_POLICY_TEXT} from '../shared/adult-consent.mjs';
import {TERMS_VERSION} from '../shared/legal-versions.mjs';
import './adult-confirmation.css';
type Status='checking'|'required'|'accepted'|'unavailable';
export default function AdultConfirmation({userId,onExit}:{userId:string;onExit:()=>Promise<void>}){
 const modal=useRef<HTMLDialogElement>(null),[status,setStatus]=useState<Status>('checking'),[checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const alive=useRef(false),accepted=useRef(false),pending=useRef(false),generation=useRef(0),request=useRef<AbortController|null>(null);
 const [termsUpdate,setTermsUpdate]=useState(false);
 const cancel=useCallback(()=>{generation.current++;pending.current=false;request.current?.abort();},[]);
 const load=useCallback(async()=>{
  if(pending.current||accepted.current)return;
  pending.current=true;const id=++generation.current,controller=new AbortController();request.current=controller;const timeout=setTimeout(()=>controller.abort(),8000);setBusy(true);setError('');
  try{
   let result:{accepted:boolean;hasAdultConsent?:boolean}|undefined;
   for(let attempt=0;attempt<2;attempt++){
    try{const value=await api<{accepted:boolean;hasAdultConsent?:boolean}>('adult-consent',{signal:controller.signal,background:true});if(typeof value.accepted!=='boolean')throw new Error('Invalid consent status');result=value;break;}
    catch(e){if(attempt===1||controller.signal.aborted||e instanceof ApiError&&e.status<500)throw e;await new Promise(resolve=>setTimeout(resolve,300));}
   }
   if(!alive.current||id!==generation.current||!result)return;
   accepted.current=result.accepted;setTermsUpdate(Boolean(result.hasAdultConsent&&!result.accepted));setStatus(result.accepted?'accepted':'required');
  }catch(e){if(alive.current&&id===generation.current){setStatus('unavailable');setError(e instanceof ApiError&&e.status===403?e.message:'No pudimos consultar tu confirmación. Puedes volver a intentarlo.');}}
  finally{clearTimeout(timeout);if(id===generation.current){pending.current=false;if(alive.current)setBusy(false);}}
 },[]);
 useEffect(()=>{
  alive.current=true;const timer=setTimeout(()=>void load(),0),retry=()=>{if(document.visibilityState==='visible')void load();};
  window.addEventListener('online',retry);window.addEventListener('focus',retry);document.addEventListener('visibilitychange',retry);
  return()=>{alive.current=false;cancel();clearTimeout(timer);window.removeEventListener('online',retry);window.removeEventListener('focus',retry);document.removeEventListener('visibilitychange',retry);};
 },[load,userId,cancel]);
 const needed=status==='required'||status==='unavailable';
 useEffect(()=>{if(needed&&!modal.current?.open)modal.current?.showModal();else if(!needed)modal.current?.close();},[needed]);
 async function accept(){
  if(!checked||pending.current||status!=='required')return;
  request.current?.abort();const id=++generation.current,controller=new AbortController();request.current=controller;pending.current=true;const timeout=setTimeout(()=>controller.abort(),8000);setBusy(true);setError('');
  try{
   const result=await api<{accepted:boolean}>('adult-consent',{method:'POST',body:JSON.stringify({adult:true,acceptTerms:true,version:ADULT_POLICY_VERSION,termsVersion:TERMS_VERSION}),signal:controller.signal});
   if(result.accepted!==true)throw new Error('Consent was not saved');
   if(!alive.current||id!==generation.current)return;
   accepted.current=true;setStatus('accepted');window.dispatchEvent(new Event('clikiss-adult-confirmed'));
  }catch(e){if(alive.current&&id===generation.current)setError(e instanceof ApiError?e.message:'No pudimos guardar tu confirmación. Intenta nuevamente.');}
  finally{clearTimeout(timeout);if(id===generation.current){pending.current=false;if(alive.current)setBusy(false);}}
 }
 return <dialog ref={modal} className="adult-confirmation" aria-labelledby="adult-confirm-title" aria-busy={busy} onCancel={e=>e.preventDefault()}>
  <span className="adult-confirm-icon"><ShieldCheck size={28}/></span>
  <h2 id="adult-confirm-title">{status==='unavailable'?'Comprobemos tu confirmación':termsUpdate?'Actualizamos nuestros documentos legales':'Un espacio solo para adultos'}</h2>
  {status==='unavailable'?<p>Tu confirmación puede estar guardada. Vuelve a consultar su estado para continuar.</p>:<><p>{termsUpdate?'Revisa las condiciones actualizadas sobre verificación humana, contenido, Aventura y privacidad, y confirma la nueva versión para continuar.':'Antes de continuar, confirma que cumples los requisitos de nuestra comunidad.'}</p><blockquote>{ADULT_POLICY_TEXT}</blockquote><p>Consulta los <Link href="/terms-and-conditions" target="_blank" rel="noopener noreferrer">Términos y Condiciones</Link> y el <Link href="/privacy-policy" target="_blank" rel="noopener noreferrer">Aviso de Privacidad</Link>. Esta declaración no sustituye la verificación de identidad necesaria para publicar contenido o estar disponible en Aventura.</p><label><input type="checkbox" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/><span>Confirmo que tengo al menos 18 años y acepto los Términos y Condiciones.</span></label></>}
  {error&&<p role="alert">{error}</p>}{busy&&<p role="status">{status==='required'?'Guardando confirmación…':'Consultando confirmación…'}</p>}
  <div><button type="button" className="secondary-button" disabled={busy} onClick={()=>void onExit()}>Salir de mi cuenta</button>{status==='unavailable'?<button type="button" className="save-button" disabled={busy} onClick={()=>void load()}>{busy?'Consultando…':'Reintentar consulta'}</button>:<button type="button" className="save-button" disabled={busy||!checked||status!=='required'} onClick={()=>void accept()}>{busy?'Guardando…':'Confirmar y continuar'}</button>}</div>
 </dialog>;
}
