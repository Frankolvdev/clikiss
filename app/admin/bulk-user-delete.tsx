'use client';
import {useEffect,useRef,useState} from 'react';
import {adminFetch} from '../api-client';
import type {UserTarget} from './user-selection';

export type BulkResult={id:string;deleted:boolean;missing?:boolean;message?:string};
export default function BulkUserDelete({users,onClose,onComplete}:{users:UserTarget[];onClose:()=>void;onComplete:(results:BulkResult[])=>void}){
 const dialog=useRef<HTMLDialogElement>(null),alive=useRef(false),acting=useRef(false);
 const [reason,setReason]=useState(''),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[results,setResults]=useState<BulkResult[]|null>(null),[done,setDone]=useState(0);
 useEffect(()=>{alive.current=true;const element=dialog.current;element?.showModal();return()=>{alive.current=false;element?.close();};},[]);
 useEffect(()=>{if(!busy)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[busy]);
 async function remove(){
  if(acting.current)return;if(confirmation!=='ELIMINAR'||reason.trim().length<5){setError('Escriba ELIMINAR y un motivo de al menos 5 caracteres.');return;}
  acting.current=true;setBusy(true);setError('');const completed:BulkResult[]=[];
  try{
   for(let offset=0;offset<users.length&&alive.current;offset+=20){
    const chunk=users.slice(offset,offset+20),response=await adminFetch('/api/v1/admin/user-management',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'bulk-delete',targets:chunk.map(user=>({userId:user.id,name:user.name,email:user.email,version:user.version})),reason:reason.trim(),confirmation})});
    const data=await response.json().catch(()=>{throw Error('El servidor no respondió correctamente. Actualice la tabla antes de reintentar.');});if(!response.ok)throw Error(data.message??'No se pudo continuar la eliminación.');
    completed.push(...data.results);if(alive.current)setDone(completed.length);
   }
  }catch(error){if(alive.current)setError(error instanceof TypeError?'Se perdió la conexión. Actualice la tabla para comprobar qué cuentas siguen pendientes.':(error as Error).message);}
  finally{acting.current=false;if(alive.current){setBusy(false);setResults(completed);onComplete(completed);}}
 }
 const deleted=results?.filter(result=>result.deleted).length??0,missing=results?.filter(result=>result.missing).length??0,failed=results?.filter(result=>!result.deleted&&!result.missing)??[];
 return <dialog className="admin-user-dialog users-bulk-dialog" ref={dialog} aria-labelledby="bulk-delete-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}><form className="admin-user-form" noValidate onSubmit={event=>{event.preventDefault();void remove();}} aria-busy={busy}>
  <header><h2 id="bulk-delete-title">Eliminar {users.length} usuarios</h2><button type="button" aria-label="Cerrar eliminación múltiple" disabled={busy} onClick={onClose}>×</button></header>
  {results===null?<><p className="user-delete-warning">Se eliminarán estas cuentas y sus contenidos. La acción es permanente. Su cuenta y las del equipo no se incluyen.</p><details className="users-selected-list"><summary>Revisar las {users.length} cuentas seleccionadas</summary><ul>{users.map(user=><li key={user.id}><strong>{user.name}</strong><span>{user.email}</span></li>)}</ul></details><label>Motivo de la eliminación<textarea value={reason} maxLength={500} disabled={busy} onChange={event=>setReason(event.target.value)}/></label><label>Escriba ELIMINAR para confirmar<input value={confirmation} autoComplete="off" disabled={busy} onChange={event=>setConfirmation(event.target.value)}/></label></>:<div role="status"><strong>{deleted} cuentas eliminadas.</strong>{missing>0&&<p>{missing} cuentas ya no existían.</p>}{done<users.length&&<p>Quedaron {users.length-done} cuentas sin confirmar. Actualice la tabla antes de reintentar.</p>}{failed.length>0&&<p>{failed.length} cuentas no pudieron eliminarse y permanecen seleccionadas.</p>}</div>}
  {busy&&<div className="users-bulk-progress" role="status"><strong>Eliminando usuarios: {done} de {users.length}</strong><progress aria-label="Progreso de eliminación de usuarios" max={users.length} value={done}/><p>Mantenga esta ventana abierta hasta terminar.</p></div>}
  {error&&<p className="admin-error" role="alert">{error}</p>}
  {failed.length>0&&<ul className="users-bulk-errors">{failed.map(result=><li key={result.id}>{users.find(user=>user.id===result.id)?.name}: {result.message}</li>)}</ul>}
  <footer><button type="button" disabled={busy} onClick={onClose}>{results?'Cerrar':'Cancelar'}</button>{results===null&&<button className="user-danger" disabled={busy||confirmation!=='ELIMINAR'||reason.trim().length<5}>{busy?'Eliminando…':'Eliminar definitivamente'}</button>}</footer>
 </form></dialog>;
}
