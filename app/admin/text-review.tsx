'use client';
import ReviewReason from './review-reason';
import {useCallback,useEffect,useState,type FormEvent} from 'react';
import {api,send} from '../api-client';
import AdminTable from './admin-table';
import {AdminLoading} from './admin-feedback';

type Row={id:string;kind:'comment'|'review';name:string;body:string;verified:boolean;moderation_revision:number};
export default function TextReview(){
 const [loading,setLoading]=useState(true),[notice,setNotice]=useState('');
 const [rows,setRows]=useState<Row[]>([]),[state,setState]=useState('pending'),[page,setPage]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState<{row:Row;decision:string}|null>(null),[reason,setReason]=useState('');
 const refresh=useCallback(async()=>{setLoading(true);setError('');try{setRows(await api<Row[]>(`admin/text-review?state=${state}&page=${page}`));}catch(e){setError((e as Error).message);}finally{setLoading(false);}},[state,page]);
 useEffect(()=>{const timer=setTimeout(()=>void refresh(),0);return()=>clearTimeout(timer);},[refresh]);
 async function submit(e:FormEvent){e.preventDefault();if(!selected)return;setBusy(true);try{await send('admin/text-review',{kind:selected.row.kind,id:selected.row.id,revision:selected.row.moderation_revision,decision:selected.decision,reason});setSelected(null);setNotice('Revisión guardada correctamente.');await refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <><p>Los comentarios y reseñas requieren identidad verificada y aprobación antes de mostrarse públicamente.</p><div className="admin-actions"><select aria-label="Estado de revisión de textos" value={state} onChange={e=>{setState(e.target.value);setPage(0);}}><option value="pending">Pendientes</option><option value="approved">Aprobados</option><option value="rejected">Rechazados</option></select><button disabled={loading||busy} onClick={()=>void refresh()}>Actualizar textos</button></div>{error&&<p className="admin-error" role="alert">{error}</p>}{notice&&<p role="status" className="admin-success">{notice}</p>}{loading?<AdminLoading label="Cargando textos para revisión…"/>:<AdminTable label="Textos para revisar" rows={rows} rowKey={row=>row.kind+row.id} columns={[
 {id:'name',title:'Persona',value:row=>row.name,render:row=><strong>{row.name}</strong>},
 {id:'kind',title:'Tipo',value:row=>row.kind,render:row=>row.kind==='comment'?'Comentario':'Reseña'},
 {id:'body',title:'Texto',value:row=>row.body,render:row=><p style={{whiteSpace:'pre-wrap'}}>{row.body}</p>},
 {id:'verified',title:'Identidad',value:row=>row.verified?1:0,render:row=><span className={`admin-badge ${row.verified?'positive':''}`}>{row.verified?'Vigente':'Sin verificar'}</span>},
 {id:'actions',title:'Acciones',render:row=><div className="admin-actions">{['approved','rejected'].map(decision=><button key={decision} disabled={busy||(decision==='approved'&&!row.verified)} onClick={()=>{setReason('');setSelected({row,decision});}}>{decision==='approved'?'Aprobar':'Rechazar'}</button>)}</div>}
 ]}/>}<footer className="admin-pagination"><button disabled={!page||busy||loading} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>Página {page+1}</span><button disabled={rows.length<30||busy||loading} onClick={()=>setPage(p=>p+1)}>Siguiente</button></footer>{selected&&<div className="admin-confirm"><form role="dialog" aria-modal="true" onSubmit={e=>void submit(e)}><h2>Confirmar revisión del texto</h2>{busy&&<AdminLoading label="Guardando revisión…"/>}{error&&<p role="alert" className="admin-error">{error}</p>}{selected.decision!=='approved'?<ReviewReason kind="text" value={reason} onChange={setReason} disabled={busy}/>:<p>Se enviará una notificación de aprobación al usuario.</p>}<div><button type="button" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button><button disabled={busy||(selected.decision!=='approved'&&reason.trim().length<5)}>{busy?'Guardando…':'Confirmar'}</button></div></form></div>}</>;
}
