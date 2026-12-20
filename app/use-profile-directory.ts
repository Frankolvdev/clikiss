"use client";
import {useCallback,useEffect,useState} from 'react';
import type {Profile} from './data';
import {uniqueProfiles} from './chat-model';
import type {Gem} from '../shared/gems';

export function useProfileDirectory(accountId?:string,gem?:Gem|null,enabled=true,advancedQuery='',basicQuery=''){
 const [profiles,setProfiles]=useState<Profile[]>([]),[status,setStatus]=useState<'loading'|'ready'|'error'>('loading'),[revision,setRevision]=useState(0);
 const refresh=useCallback(()=>setRevision(value=>value+1),[]);
 useEffect(()=>{
  if(!enabled)return;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const update=()=>{if(document.hidden)return;clearTimeout(timer);timer=setTimeout(refresh,200);};
  const account=(event:Event)=>{const type=(event as CustomEvent<{type?:string}>).detail?.type;if(type==='account'||type==='sync')update();};
  window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);
  window.addEventListener('conecta-chat-event',account);
  window.addEventListener('conecta-profile-update',update);
  return()=>{clearTimeout(timer);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);window.removeEventListener('conecta-chat-event',account);window.removeEventListener('conecta-profile-update',update);};
 },[accountId,enabled,refresh]);
 useEffect(()=>{
  let stopped=false,activeRequest:AbortController|undefined;
  async function load(){
   await Promise.resolve();if(stopped)return;setStatus('loading');
   for(let attempt=0;attempt<2;attempt++){
    activeRequest=new AbortController();const timeout=window.setTimeout(()=>activeRequest?.abort(),6000);
    let retryable=true;
    try{
     const params=new URLSearchParams(basicQuery);for(const [key,value] of new URLSearchParams(advancedQuery))params.set(key,value);if(gem&&!params.has('gems'))params.set('gem',gem);
     const response=await fetch('/api/v1/profiles'+(params.size?'?'+params:''),{credentials:'same-origin',cache:'no-store',signal:activeRequest.signal});
     if(response.status===403&&advancedQuery){window.dispatchEvent(new CustomEvent('clikiss-discovery-filters',{detail:''}));return;}
     retryable=response.status>=500||response.status===408||response.status===429;
     if(!response.ok)throw new Error('Profiles unavailable');
     const value=await response.json();if(!Array.isArray(value))throw new Error('Invalid profile response');
     if(!stopped){setProfiles(uniqueProfiles(value));setStatus('ready');}return;
    }catch{if(stopped)return;if(!retryable||attempt===1){setStatus('error');return;}}
    finally{window.clearTimeout(timeout);}
    await new Promise(resolve=>window.setTimeout(resolve,400));if(stopped)return;
   }
  }
  if(!enabled)return;
  void load();
  const online=()=>refresh();window.addEventListener('online',online);
  return()=>{stopped=true;activeRequest?.abort();window.removeEventListener('online',online);};
 },[accountId,gem,revision,refresh,enabled,advancedQuery,basicQuery]);
 return {profiles,setProfiles,status,refresh};
}
