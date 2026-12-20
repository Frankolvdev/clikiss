'use client';
import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import DataTable,{Column,type DataTableRef} from 'datatables.net-react';
import DtCore from 'datatables.net-dt';
import 'datatables.net-responsive-dt';
import type {Options,ColumnOptions} from 'datatables.net';
import {ChevronDown} from 'lucide-react';
import {adminFetch} from '../api-client';
import UserEditor,{type EditorState} from './user-editor';
import BulkUserDelete,{type BulkResult} from './bulk-user-delete';
import {createUserSelection,type UserSelection,type UserTarget} from './user-selection';
import {useTableResize} from './use-table-resize';
import 'datatables.net-dt/css/dataTables.dataTables.css';
import 'datatables.net-responsive-dt/css/responsive.dataTables.css';
import './users-manager.css';
// DataTables registration is not a React hook.
// eslint-disable-next-line react-hooks/rules-of-hooks
DataTable.use(DtCore);
export type ManagedUser={id:string;name:string;email:string;verified:boolean;created_at:string;suspended_at:string|null;role:string|null;location:string;gender:string;bio:string;version:string;synthetic:boolean};
const roles:Record<string,string>={superadmin:'Superadministrador',none:'Sin rol',admin:'Administrador',moderator:'Moderador',support:'Soporte'};
type Filters={role:string;status:string;verification:string};
const priority=(responsivePriority:number,className?:string):ColumnOptions&{responsivePriority:number}=>({responsivePriority,className});
export default function UsersManager({role,userId,version,onAction,onSelfChange}:{role:string;userId:string;version:number;onAction:(value:Record<string,unknown>)=>void;onSelfChange:(revoked:boolean)=>Promise<void>}){
 const table=useRef<DataTableRef>(null),root=useRef<HTMLElement>(null),pending=useRef<AbortController|null>(null),currentFilters=useRef<Filters>({role:'all',status:'all',verification:'all'});
 const [filters,setFilters]=useState<Filters>({role:'all',status:'all',verification:'all'}),[error,setError]=useState(''),[notice,setNotice]=useState(''),[editor,setEditor]=useState<EditorState|null>(null),[pageRows,setPageRows]=useState<ManagedUser[]>([]),[bulk,setBulk]=useState<UserTarget[]|null>(null),[selecting,setSelecting]=useState(false),[loadingRows,setLoadingRows]=useState(true);
 const [selection]=useState(createUserSelection),selected=useSyncExternalStore(selection.subscribe,selection.getSnapshot,selection.getSnapshot);
 const canManage=['superadmin','admin'].includes(role),eligible=pageRows.filter(row=>canManage&&row.id!==userId&&!row.role);
 useTableResize(table,root);
 const options=useMemo<Options>(()=>({
  serverSide:true,processing:true,pageLength:25,lengthMenu:[10,25,50,100],order:[[8,'desc']],searchDelay:350,autoWidth:true,
  responsive:{details:{type:'column',target:0,renderer:DtCore.Responsive.renderer.listHiddenNodes()}},
  language:{search:'Buscar:',searchPlaceholder:'Nombre, correo o ID',lengthMenu:'Mostrar _MENU_ usuarios',info:'Mostrando _START_ a _END_ de _TOTAL_ usuarios',infoEmpty:'Sin usuarios que mostrar',infoFiltered:'(de _MAX_ usuarios en total)',zeroRecords:'No hay usuarios para estos filtros.',emptyTable:'No hay usuarios registrados.',processing:'Cargando usuarios…',loadingRecords:'Cargando…',paginate:{first:'Primera',last:'Última',next:'Siguiente',previous:'Anterior'}},
  ajax:async(data,callback)=>{
   setLoadingRows(true);setPageRows([]);
   pending.current?.abort();const controller=new AbortController();pending.current=controller;
   const request=data as {draw:number;start:number;length:number;search:{value:string};order:{column:number;dir:string}[];columns:{data:string|null}[]};
   const ordered=request.columns?.[request.order[0]?.column??8]?.data??'created_at';
   const params=new URLSearchParams({draw:String(request.draw),start:String(request.start),length:String(request.length),'search[value]':request.search.value,sortBy:ordered,'order[0][dir]':request.order[0]?.dir??'desc',...currentFilters.current});
   try{const response=await adminFetch('/api/v1/admin/user-management?'+params,{credentials:'same-origin',cache:'no-store',signal:controller.signal});const result=await response.json();if(!response.ok)throw Error(result.message??'No se pudieron cargar los usuarios.');if(controller.signal.aborted)return;setError('');setPageRows(result.data);callback(result);}
   catch(error){if(controller.signal.aborted)return;setError((error as Error).message);setPageRows([]);callback({draw:request.draw,recordsTotal:0,recordsFiltered:0,data:[]});}
   finally{if(!controller.signal.aborted)setLoadingRows(false);}
  }
 }),[]);
 useEffect(()=>{table.current?.dt()?.ajax.reload(undefined,false);},[version]);
 useEffect(()=>{currentFilters.current=filters;table.current?.dt()?.ajax.reload();},[filters]);
 useEffect(()=>()=>pending.current?.abort(),[]);
 useEffect(()=>{const body=table.current?.dt()?.table().body();if(body)body.inert=loadingRows;},[loadingRows]);
 useEffect(()=>{const element=root.current;if(!element)return;const closeMenus=(event:Event)=>{const target=event.target as HTMLElement,current=target.closest('.user-actions-menu');for(const menu of element.querySelectorAll<HTMLDetailsElement>('.user-actions-menu[open]'))if(menu!==current||target.closest('button'))menu.open=false;};element.addEventListener('click',closeMenus);return()=>element.removeEventListener('click',closeMenus);},[]);
 useEffect(()=>{const api=table.current?.dt();if(!api)return;const display=(_event:unknown,_dt:unknown,row:{node:()=>HTMLElement},open:boolean)=>{row.node()?.querySelector('.user-details-toggle')?.setAttribute('aria-expanded',String(open));};api.on('responsive-display.adminUsers',display);return()=>{api.off('responsive-display.adminUsers',display);};},[]);
 function choosePage(checked:boolean){const next=new Map(selection.getSnapshot());for(const row of eligible){if(checked)next.set(row.id,row);else next.delete(row.id);}if(next.size>500){setError('Seleccione como máximo 500 cuentas por operación.');return;}selection.replace(next);}
 async function chooseAll(){
  setSelecting(true);setError('');
  try{const params=new URLSearchParams({...currentFilters.current,selection:'1','search[value]':String(table.current?.dt()?.search()??'')});const response=await adminFetch('/api/v1/admin/user-management?'+params,{cache:'no-store'});const result=await response.json();if(!response.ok)throw Error(result.message??'No se pudo obtener la selección.');selection.replace(new Map((result.data as ManagedUser[]).map(row=>[row.id,row])));setNotice(`Se seleccionaron ${result.data.length} cuentas eliminables del filtro actual.`);}
  catch(error){setError((error as Error).message);}finally{setSelecting(false);}
 }
 function finishBulk(results:BulkResult[]){const next=new Map(selection.getSnapshot());for(const row of results)if(row.deleted||row.missing)next.delete(row.id);selection.replace(next);setNotice(`Se eliminaron ${results.filter(row=>row.deleted).length} cuentas. Las que no se pudieron eliminar permanecen seleccionadas.`);table.current?.dt()?.ajax.reload(undefined,false);}
 function filter(field:keyof Filters,label:string,choices:Record<string,string>){return <label>{label}<select value={filters[field]} onChange={event=>{selection.replace(new Map());setFilters(current=>({...current,[field]:event.target.value}));}}>{Object.entries(choices).map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label>;}
 async function saved(result:{self:boolean;sessionRevoked:boolean}){setEditor(null);setNotice('Cambios guardados correctamente.');table.current?.dt()?.ajax.reload(undefined,false);if(result.self)await onSelfChange(result.sessionRevoked);}
 return <section ref={root} className="admin-users" aria-label="Gestión de usuarios" aria-busy={loadingRows}>
  <div className="users-toolbar"><p>Busque por nombre, correo o ID. Abra los detalles para consultar los demás datos.</p>{canManage&&<button className="user-primary" onClick={()=>{setNotice('');setEditor({action:'create'});}}>Registrar usuario</button>}</div>
  <div className="users-filters">{filter('status','Estado',{all:'Todos los estados',active:'Activos',suspended:'Suspendidos'})}{filter('verification','Correo',{all:'Todos los correos',verified:'Confirmados',pending:'Sin confirmar'})}{filter('role','Rol',{all:'Todos los roles',...roles})}</div>
  {canManage&&<div className="users-selection-toolbar"><PageSelection rows={eligible} selected={selected} onChange={choosePage}/><span>{selected.size} seleccionados</span><button type="button" disabled={selecting} onClick={()=>void chooseAll()}>{selecting?'Seleccionando…':'Seleccionar todos los resultados'}</button><button type="button" disabled={!selected.size||selecting} onClick={()=>selection.replace(new Map())}>Limpiar selección</button><button type="button" className="user-danger" disabled={!selected.size||selecting} onClick={()=>setBulk([...selected.values()])}>Eliminar seleccionados ({selected.size})</button><small>Máximo 500. Su cuenta y las del equipo quedan excluidas.</small></div>}
  {error&&<p className="admin-error" role="alert">{error}</p>}{notice&&<p className="users-success" role="status">{notice}</p>}
  <DataTable ref={table} options={options} className="display users-table" >
   <Column data={null} title="" options={{ariaTitle:'Detalles',className:'dtr-control all users-control-column',orderable:false,searchable:false,width:'28px'}}>{(_value:unknown,_type:string,row:ManagedUser)=><button type="button" className="user-details-toggle" aria-label={`Ver detalles de ${row.name}`} aria-expanded="false"><ChevronDown size={16}/></button>}</Column>
   <Column data={null} title="" options={{ariaTitle:'Selección',visible:canManage,className:'all users-select-column',orderable:false,searchable:false,width:'28px'}}>{(_value:unknown,_type:string,row:ManagedUser)=><UserCheckbox row={row} store={selection} disabled={!canManage||row.id===userId||!!row.role} onLimit={()=>setError('Seleccione como máximo 500 cuentas por operación.')}/>}</Column>
   <Column data="name" title="Nombre" options={priority(1,'all')}>{(value:string,_type:string,row:ManagedUser)=><span className="user-name">{value}{row.synthetic&&<small>Cuenta de prueba</small>}</span>}</Column>
   <Column data="email" title="Correo" options={priority(2)}>{(value:string)=><span className="user-email">{value}</span>}</Column>
   <Column data="id" title="ID" options={priority(3)}>{(value:string)=><code className="user-id" title={value}>{value}</code>}</Column>
   <Column data="role" title="Rol" options={{className:'none'}}>{(value:string|null)=><span>{roles[value??'none']??value}</span>}</Column>
   <Column data="verified" title="Correo confirmado" options={{className:'none'}}>{(value:boolean)=><span className={`user-badge ${value?'positive':''}`}>{value?'Confirmado':'Pendiente'}</span>}</Column>
   <Column data="suspended_at" title="Estado" options={{className:'none'}}>{(value:string|null)=><span className={`user-badge ${value?'negative':'positive'}`}>{value?'Suspendido':'Activo'}</span>}</Column>
   <Column data="created_at" title="Registro" options={{className:'none'}}>{(value:string)=><time dateTime={value}>{new Date(value).toLocaleDateString('es-MX')}</time>}</Column>
   <Column data={null} title="Acciones" options={{className:'all users-actions-column',orderable:false,searchable:false,width:'95px'}}>{(_value:unknown,_type:string,row:ManagedUser)=><details className="user-actions-menu"><summary aria-label={`Acciones de ${row.name}`}>Acciones <ChevronDown size={13}/></summary><div className="user-row-actions">
    {canManage&&(row.role!=='superadmin'||role==='superadmin')&&<><button aria-label={`Editar a ${row.name}`} onClick={()=>setEditor({action:'edit',user:row})}>Editar</button><button aria-label={`Cambiar contraseña de ${row.name}`} onClick={()=>setEditor({action:'password',user:row})}>Contraseña</button></>}
    {canManage&&row.id!==userId&&(row.role!=='superadmin'||role==='superadmin')&&<button className="user-danger" aria-label={`Eliminar a ${row.name}`} onClick={()=>setEditor({action:'delete',user:row})}>Eliminar</button>}
    {role!=='support'&&row.id!==userId&&(canManage||!row.role)&&(row.role!=='superadmin'||role==='superadmin')&&<button onClick={()=>onAction({action:row.suspended_at?'restore':'suspend',userId:row.id})}>{row.suspended_at?'Restaurar cuenta':'Suspender cuenta'}</button>}
    {canManage&&row.id!==userId&&(row.role!=='superadmin'||role==='superadmin')&&<select aria-label={`Cambiar rol de ${row.name}`} value={row.role??'none'} onChange={event=>onAction({action:'role',userId:row.id,role:event.target.value})}>{Object.entries(roles).filter(([value])=>value!=='superadmin'||role==='superadmin').map(([value,text])=><option key={value} value={value}>{text}</option>)}</select>}
    {role==='support'&&<span>Solo consulta</span>}
   </div></details>}</Column>
  </DataTable>
  {editor&&<UserEditor key={`${editor.action}-${editor.user?.id??'new'}`} editor={editor} onClose={()=>setEditor(null)} onSaved={result=>void saved(result)}/>}
  {bulk&&<BulkUserDelete users={bulk} onClose={()=>setBulk(null)} onComplete={finishBulk}/>}
 </section>;
}
function UserCheckbox({row,store,disabled,onLimit}:{row:ManagedUser;store:UserSelection;disabled:boolean;onLimit:()=>void}){
 const selected=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 return <input className="user-select-checkbox" type="checkbox" aria-label={`Seleccionar a ${row.name}`} title={disabled?'Su cuenta y las del equipo se gestionan individualmente':undefined} disabled={disabled} checked={selected.has(row.id)} onChange={event=>{const next=new Map(store.getSnapshot());if(event.target.checked){if(next.size>=500){onLimit();return;}next.set(row.id,row);}else next.delete(row.id);store.replace(next);}}/>;
}
function PageSelection({rows,selected,onChange}:{rows:ManagedUser[];selected:Map<string,UserTarget>;onChange:(checked:boolean)=>void}){
 const input=useRef<HTMLInputElement>(null),count=rows.filter(row=>selected.has(row.id)).length;
 useEffect(()=>{if(input.current)input.current.indeterminate=count>0&&count<rows.length;},[count,rows.length]);
 return <label><input ref={input} type="checkbox" checked={rows.length>0&&count===rows.length} disabled={!rows.length} onChange={event=>onChange(event.target.checked)}/>Seleccionar esta página</label>;
}
