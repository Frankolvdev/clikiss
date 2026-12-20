"use client";
import {AdminLoading} from './admin-feedback';
import {useEffect,useState,type FormEvent} from 'react';
import {MailCheck} from 'lucide-react';
import {api,send} from '../api-client';
import './registration-settings.css';
import PaymentPreparation from './payment-preparation';

type Settings={platformName:string;requireEmailVerification:boolean;revision:number;updatedAt:string|null};
export default function RegistrationSettings(){
 const [settings,setSettings]=useState<Settings|null>(null);
 const [platformName,setPlatformName]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{
  let active=true;
  void api<Settings>('admin/settings').then(value=>{if(active){setSettings(value);setPlatformName(value.platformName);}}).catch(error=>{if(active)setError(error.message);});
  return()=>{active=false;};
 },[]);
 async function saveName(event:FormEvent){
  event.preventDefault();if(!settings||busy)return;
  const name=platformName.trim();if(!name||name.length>80||/[\r\n]/.test(name)){setError('Escribe un nombre de plataforma de entre 1 y 80 caracteres.');setNotice('');return;}
  setBusy(true);setError('');setNotice('');
  try{const value=await send<Settings>('admin/settings',{requireEmailVerification:settings.requireEmailVerification,revision:settings.revision,platformName:name});setSettings(value);setPlatformName(value.platformName);setNotice('Nombre guardado. Los próximos correos usarán esta marca.');}
  catch(error){setError((error as Error).message);}finally{setBusy(false);}
 }
 async function toggle(){
  if(!settings||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const value=await send<Settings>('admin/settings',{requireEmailVerification:!settings.requireEmailVerification,revision:settings.revision});
   setSettings(value);setNotice('Configuración guardada.');
   window.dispatchEvent(new Event('conecta-registration-settings'));
   try{localStorage.setItem('clikiss-registration-policy-updated',String(Date.now()));}catch{/* Other tabs refresh on focus as well. */}
  }catch(error){setError((error as Error).message);}finally{setBusy(false);}
 }
 return <><PaymentPreparation/><section className="registration-settings" aria-labelledby="registration-settings-title">
  <div className="registration-settings-heading"><MailCheck size={24}/><div><h2 id="registration-settings-title">Registro de usuarios</h2><p>Configura la confirmación del correo electrónico.</p></div></div>
  {busy&&<AdminLoading label="Guardando configuración…"/>}
  {settings&&<form className="platform-name-form" noValidate onSubmit={event=>void saveName(event)}><label htmlFor="platform-name">Nombre de la plataforma</label><input id="platform-name" name="platformName" value={platformName} maxLength={80} disabled={busy} aria-required="true" aria-describedby="platform-name-help" onChange={event=>{setPlatformName(event.target.value);setError('');setNotice('');}}/><p id="platform-name-help">Se utiliza como nombre del remitente y marca en los asuntos y mensajes de los correos del sistema.</p><button type="submit" disabled={busy||platformName.trim()===settings.platformName}>Guardar nombre</button></form>}
  {settings?<><div className="registration-setting-row"><div><h3 id="verification-setting-label">Exigir verificación de correo</h3><p id="verification-setting-description">{settings.requireEmailVerification?'Los usuarios deben confirmar su correo mediante un enlace antes de ingresar.':'Los usuarios pueden registrarse e ingresar sin confirmar su correo.'}</p></div>
   <button type="button" role="switch" aria-checked={settings.requireEmailVerification} aria-labelledby="verification-setting-label" aria-describedby="verification-setting-description" aria-busy={busy} disabled={busy} className="registration-switch" onClick={()=>void toggle()}><span/></button>
  </div><p className="registration-setting-state">{busy?'Guardando…':settings.requireEmailVerification?'Verificación obligatoria activada':'Verificación obligatoria desactivada'}</p>
  <p className="registration-setting-help">Esta opción se aplica únicamente a los registros nuevos. Al desactivarla, las cuentas nuevas inician sesión automáticamente. Si la activas después, quienes se registraron sin verificación conservarán su acceso; las cuentas que se registraron con verificación obligatoria deberán confirmar su correo. Los cambios quedan registrados en auditoría.</p></>:!error&&<p role="status">Cargando configuración…</p>}
  {error&&<p className="admin-error" role="alert">{error}</p>}{notice&&<p className="registration-setting-saved" role="status">{notice}</p>}
 </section></>;
}
