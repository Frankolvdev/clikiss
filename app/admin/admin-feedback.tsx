'use client';
import {useEffect,useState} from 'react';
import {LoaderCircle} from 'lucide-react';
export function AdminLoading({label='Cargando registros…'}:{label?:string}){return <div className="admin-loading" role="status"><LoaderCircle className="admin-spinner" size={22}/><span>{label}</span></div>;}
export default function AdminActivity(){
 const [requests,setRequests]=useState<Map<number,boolean>>(new Map());
 useEffect(()=>{const update=(event:Event)=>{const {id,phase,mutation}=(event as CustomEvent<{id:number;phase:string;mutation:boolean}>).detail;setRequests(old=>{const next=new Map(old);if(phase==='start')next.set(id,mutation);else next.delete(id);return next;});};window.addEventListener('clikiss-admin-activity',update);return()=>window.removeEventListener('clikiss-admin-activity',update);},[]);
 const busy=requests.size>0,mutation=[...requests.values()].some(Boolean);
 return busy?<div className="admin-activity is-busy" role="status" aria-live="polite" aria-atomic="true"><LoaderCircle size={17} className="admin-spinner"/><span>{mutation?'Aplicando cambios… No repitas la acción.':'Cargando datos…'}</span><span className="admin-activity-track"/></div>:null;
}
