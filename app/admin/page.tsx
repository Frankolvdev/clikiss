"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {ShieldCheck,Users,Flag,Image as ImageIcon,History,LayoutDashboard,Search,ArrowLeft,LogOut,Settings2} from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {useRouter} from 'next/navigation';
const UsersManager=dynamic(()=>import("./users-manager"),{ssr:false,loading:()=> <p>Cargando usuarios…</p>});
import Image from "next/image";
import BrandLogo from "../brand-logo";
import AdminActivity,{AdminLoading} from './admin-feedback';
import AdminTable from './admin-table';
import BackofficeNotifications from './notifications';
import {useRealtime} from '../use-realtime';
import CallCapacity from './call-capacity';
import IdentityReview from './identity-review';
import TextReview from './text-review';
import MediaReview from './media-review';
import RegistrationSettings from './registration-settings';
import ReputationManager from './reputation-manager';
import CommerceManager from './commerce-manager';
import '../centenario-wallet.css';
import StaffSecurity from "./security";
import TestUsers from "./test-users";
import AuthProvider,{useAuth} from "../auth-context";
import {api,send,ApiError} from "../api-client";
import "./admin.css";

type Row=Record<string,string|number|boolean|null>;
type Section='overview'|'users'|'posts'|'reports'|'audit'|'test-users'|'settings'|'media-review'|'text-review'|'identity-review'|'reputation'|'commerce';
export default function AdminPage(){return <AuthProvider><AdminSession /></AuthProvider>;}
function AdminSession(){const {user}=useAuth();return <Admin key={user?.id??"guest"}/>;}
function Admin(){
 const router=useRouter();
 const routerRef=useRef(router);
 useEffect(()=>{routerRef.current=router;},[router]);
 const [redirecting,setRedirecting]=useState(false),[staffEmailRequired,setStaffEmailRequired]=useState(false);
 const {user,ready,openAuth,signOut,refreshSession}=useAuth();
 const userId=user?.id;
 const refreshId=useRef(0);
 const pendingRequest=useRef<AbortController|null>(null);
 const [role,setRole]=useState(''),[section,setSection]=useState<Section>('overview'),[counts,setCounts]=useState<Row>({}),[rows,setRows]=useState<Row[]>([]);
 const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[page,setPage]=useState(0),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{const timer=setTimeout(()=>{const params=new URL(location.href).searchParams,selected=params.get('section');if(params.has('identity'))setSection('identity-review');else if(selected&&['overview','users','posts','reports','audit','test-users','settings','media-review','text-review','identity-review','reputation','commerce'].includes(selected))setSection(selected as Section);},0);return()=>clearTimeout(timer);},[]);
 const [security,setSecurity]=useState(false),[factorEnabled,setFactorEnabled]=useState(false);
 const realtimeStatus=useRealtime(role&&!security?userId:undefined);
 const [action,setAction]=useState<Record<string,unknown>|null>(null),[reason,setReason]=useState('');
 const [panelsVersion,setPanelsVersion]=useState(0),[notice,setNotice]=useState('');
 const [settingsVersion,setSettingsVersion]=useState(0),[usersVersion,setUsersVersion]=useState(0);
 const refresh=useCallback(async()=>{
  if(!userId)return;
  const request=++refreshId.current;pendingRequest.current?.abort();const controller=new AbortController();pendingRequest.current=controller;const timeout=setTimeout(()=>controller.abort(),10000);setLoading(true);setError('');setStaffEmailRequired(false);
  try{const overview=await api<{role:string;counts:Row;requiresTwoFactor:boolean;twoFactorEnabled:boolean}>('admin/overview',{signal:controller.signal});if(request!==refreshId.current)return;setRole(overview.role);setCounts(overview.counts);setFactorEnabled(overview.twoFactorEnabled);if(overview.requiresTwoFactor){setSecurity(true);setRows([]);return;}setSecurity(false);
   if(section==='settings')setSettingsVersion(value=>value+1);
   else if(section==='users')setUsersVersion(value=>value+1);
   else if(section!=='overview'&&section!=='test-users'&&section!=='media-review'&&section!=='text-review'&&section!=='identity-review'&&section!=='reputation'&&section!=='commerce'){const next=await api<Row[]>(`admin/${section}?${new URLSearchParams({q:search,page:String(page)})}`,{signal:controller.signal});if(request===refreshId.current)setRows(next);}
  }catch(err){if(request!==refreshId.current)return;if(err instanceof ApiError&&err.status===403&&err.code!=='STAFF_EMAIL_REQUIRED'){setRole('');setRows([]);setAction(null);setRedirecting(true);routerRef.current.replace('/');return;}setStaffEmailRequired(err instanceof ApiError&&err.code==='STAFF_EMAIL_REQUIRED');setError(controller.signal.aborted?'La comprobación tardó demasiado. Vuelve a intentarlo.':(err as Error).message);}finally{clearTimeout(timeout);if(request===refreshId.current)setLoading(false);}
 },[userId,section,search,page]);
 useEffect(()=>{const timer=setTimeout(()=>void refresh(),0);return()=>{clearTimeout(timer);pendingRequest.current?.abort();};},[refresh]);
 async function submit(event:FormEvent){event.preventDefault();if(!action)return;setLoading(true);setNotice('');try{await send('admin/actions',{...action,reason});setAction(null);setReason('');setNotice('Acci\u00f3n guardada correctamente.');await refresh();}catch(err){setError((err as Error).message);}finally{setLoading(false);}}
 const tabs=[{id:'overview',label:'Resumen',icon:LayoutDashboard},{id:'users',label:'Usuarios',icon:Users},{id:'reports',label:'Reportes',icon:Flag},...(role!=='support'?[{id:'identity-review',label:'Verificación de identidad',icon:ShieldCheck},{id:'reputation',label:'Encuentros y VIP',icon:ShieldCheck},{id:'text-review',label:'Revisión de textos',icon:ShieldCheck},{id:'media-review',label:'Revisión de archivos',icon:ShieldCheck},{id:'posts',label:'Publicaciones',icon:ImageIcon}]:[]),...(['superadmin','admin'].includes(role)?[{id:'test-users',label:'Cuentas de prueba',icon:Users},{id:'commerce',label:'Centenarios y pagos',icon:History},{id:'settings',label:'Configuración',icon:Settings2},{id:'audit',label:'Auditoría',icon:History}]:[])];
 if(!ready||redirecting||(user&&!role&&loading))return <main className="admin-gate"><AdminLoading label={redirecting?'Volviendo a CliKiss…':'Comprobando acceso al panel…'}/></main>;
 if(user&&!role&&!staffEmailRequired)return <main className="admin-gate"><p role="alert">No pudimos comprobar tu acceso. Inténtalo de nuevo.</p><button onClick={()=>void refresh()}>Reintentar</button><Link href="/">Volver a CliKiss</Link></main>;
 if(!user||!role)return <main className="admin-gate"><BrandLogo /><h1>Administración de CliKiss</h1><p>{error||'Inicia sesión con una cuenta autorizada para continuar.'}</p><button onClick={()=>openAuth(staffEmailRequired?'verify':'login')}>{staffEmailRequired?'Confirmar correo':'Iniciar sesión'}</button>{user&&<button onClick={()=>void signOut()}>Cerrar sesión</button>}<Link href="/">Volver a CliKiss</Link></main>;
 return <main className="admin-shell"><aside className="admin-sidebar"><Link className="admin-brand" href="/"><BrandLogo /><span>administración</span></Link><nav>{tabs.map(({id,label,icon:Icon})=><button key={id} className={section===id?'selected':''} onClick={()=>{setSection(id as Section);const url=new URL(location.href);url.searchParams.set('section',id);url.searchParams.delete('identity');history.replaceState(null,'',url);setRows([]);setError('');setPage(0);setSearch('');setQuery('');}}><Icon size={18}/>{label}</button>)}</nav><div className="admin-account"><strong>{user.user_metadata.display_name}</strong><small>{role}</small><button onClick={()=>void signOut()}><LogOut size={15}/>Cerrar sesión</button><Link href="/"><ArrowLeft size={14}/>Volver a la plataforma</Link></div></aside>
 <section className="admin-workspace"><header><div><span>CONTROL DE LA COMUNIDAD</span><h1>{tabs.find((tab)=>tab.id===section)?.label}</h1><p>Decisiones claras. Acciones registradas.</p></div><div className="admin-header-actions">{!security&&<BackofficeNotifications connectionStatus={realtimeStatus} onNavigate={target=>{if(!tabs.some(tab=>tab.id===target))return;setSection(target as Section);setPanelsVersion(value=>value+1);setRows([]);setError('');setPage(0);setSearch('');setQuery('');const url=new URL(location.href);url.searchParams.set('section',target);url.searchParams.delete('identity');history.replaceState(null,'',url);}}/>}<button onClick={()=>{setPanelsVersion(value=>value+1);void refresh();}} disabled={loading} aria-busy={loading}>{loading?'Actualizando…':'Actualizar'}</button></div></header>
 <AdminActivity/>{loading&&<AdminLoading label="Actualizando panel…"/>}{error&&<p className="admin-error" role="alert">{error}</p>}
 {notice&&<p className="admin-success" role="status">{notice}</p>}{security?<StaffSecurity onDone={()=>{setSecurity(false);void refresh();}}/>:section==='users'?<UsersManager role={role} userId={user.id} version={usersVersion} onAction={setAction} onSelfChange={async revoked=>{await refreshSession();if(revoked)openAuth('login');}}/>:section==='identity-review'?<IdentityReview key={panelsVersion}/>:section==='commerce'?<CommerceManager key={panelsVersion}/>:section==='reputation'?<ReputationManager key={panelsVersion}/>:section==='text-review'?<TextReview key={panelsVersion}/>:section==='media-review'?<MediaReview key={panelsVersion} actorId={user.id} role={role}/>:section==='settings'?<RegistrationSettings key={settingsVersion}/>:section==='test-users'?<TestUsers key={panelsVersion}/>:section==='overview'?<><div className="admin-stats">{[{key:'users',label:'Cuentas'},{key:'posts',label:'Publicaciones'},{key:'reports',label:'Reportes abiertos'},{key:'suspended',label:'Suspendidos'},{key:'queued',label:'Archivos en proceso'}].map((stat)=><article key={stat.key}><span>{stat.label}</span><strong>{counts[stat.key]??0}</strong></article>)}</div>{['superadmin','admin'].includes(role)&&<CallCapacity/>}<div className="admin-welcome">{!factorEnabled&&<button onClick={()=>setSecurity(true)}>Activar segundo factor</button>}<ShieldCheck size={30}/><h2>Un espacio que se cuida</h2><p>Gestiona perfiles, revisa reportes y modera contenido desde el menú. Las acciones requieren un motivo y quedan en auditoría.</p></div></>:<>
 {['posts','reports','audit'].includes(section)&&<form className="admin-search" onSubmit={(event)=>{event.preventDefault();setPage(0);setSearch(query);}}><Search size={17}/><input aria-label="Buscar" placeholder={section==='posts'?'Texto de la publicación':section==='reports'?'Motivo o persona que reporta':'Acción, actor o destino'} value={query} onChange={(event)=>setQuery(event.target.value)}/><button>Buscar</button></form>}
 {!loading&&<AdminTable key={section+page+search} label={tabs.find(tab=>tab.id===section)?.label??'Registros'} rows={rows} rowKey={row=>String(row.id)} columns={[
  {id:'main',title:section==='audit'?'Acción':section==='reports'?'Reporte':'Publicación',value:row=>String(row.name??row.caption??row.reason??row.action??''),render:row=><div className="admin-cell-stack"><strong>{String(row.name??row.caption??row.reason??row.action??'Registro')}</strong>{section==='reports'&&<small>Perfil: {row.target_user_id??'—'} · Publicación: {row.post_id??'—'}</small>}{section==='audit'&&<small>Destino: {row.target_id??'—'}</small>}</div>},
  {id:'author',title:section==='audit'?'Actor':section==='reports'?'Reporta':'Autor',value:row=>String(row.email??row.author??row.reporter??row.actor??''),render:row=>String(row.email??row.author??row.reporter??row.actor??'Sistema')},
  {id:'date',title:'Fecha',value:row=>String(row.created_at??''),render:row=>row.created_at?new Date(String(row.created_at)).toLocaleString('es-MX'):'—'},
  ...(section==='posts'?[{id:'media',title:'Contenido',render:(row:Row)=><div className="admin-media">{String(row.mime).startsWith('image/')?<Image unoptimized width={130} height={130} alt="Publicación a revisar" src={`/api/v1/media/${row.media_id}?moderation=1`}/>:<video controls preload="none" src={`/api/v1/media/${row.media_id}?moderation=1`}/>}</div>}]:[]),
  ...(section==='reports'?[{id:'state',title:'Estado',value:(row:Row)=>String(row.status),render:(row:Row)=><span className="admin-badge">{row.status==='open'?'Abierto':row.status==='resolved'?'Resuelto':'Descartado'}</span>}]:[]),
  ...(section!=='audit'?[{id:'actions',title:'Acciones',render:(row:Row)=><div className="admin-actions">
   {section==='posts'&&<button onClick={()=>setAction({action:row.hidden_at?'restore-post':'hide-post',id:row.id})}>{row.hidden_at?'Restaurar publicación':'Ocultar publicación'}</button>}
   {section==='reports'&&role!=='support'&&row.status==='open'&&<><button onClick={()=>setAction({action:'report-status',id:row.id,status:'resolved'})}>Resolver</button><button onClick={()=>setAction({action:'report-status',id:row.id,status:'dismissed'})}>Descartar</button>{row.review_id&&<button onClick={()=>setAction({action:'hide-review',id:row.review_id})}>Ocultar reseña</button>}{row.post_id&&<button onClick={()=>setAction({action:'hide-post',id:row.post_id})}>Ocultar publicación</button>}{row.target_user_id&&<button onClick={()=>setAction({action:'suspend',userId:row.target_user_id})}>Suspender perfil</button>}</>}
  </div>}]:[])
 ]}/>}
 <footer className="admin-pagination"><button disabled={!page||loading} onClick={()=>setPage((value)=>value-1)}>Anterior</button><span>Página {page+1}</span><button disabled={rows.length<(section==='audit'?50:30)||loading} onClick={()=>setPage((value)=>value+1)}>Siguiente</button></footer></>}
 </section>{action&&<div className="admin-confirm"><form role="dialog" aria-modal="true" aria-labelledby="admin-confirm-title" onSubmit={(event)=>void submit(event)}><h2 id="admin-confirm-title">Confirmar acción</h2>{loading&&<AdminLoading label="Aplicando cambios…"/>}{error&&<p role="alert" className="admin-error">{error}</p>}<p>Explica el motivo. Quedará registrado para el equipo.</p><textarea required minLength={5} maxLength={500} aria-label="Motivo de la acción" value={reason} onChange={(event)=>setReason(event.target.value)} autoFocus/><div><button type="button" disabled={loading} onClick={()=>{setAction(null);setReason('');}}>Cancelar</button><button disabled={loading||reason.trim().length<5}>{loading?'Aplicando cambios…':'Confirmar'}</button></div></form></div>}</main>;
}
