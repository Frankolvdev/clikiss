import {api} from './api-client';

let pending:Promise<boolean>|null=null;
export class PublicationAccessDeferred extends Error{constructor(){super('La publicación no se ha enviado.');this.name='PublicationAccessDeferred';}}

function promptVerification(status:string|undefined,previous:HTMLElement|null){
 return new Promise<void>(resolve=>{
  const overflow=document.body.style.overflow,dialog=document.createElement('dialog');document.body.style.overflow='hidden';dialog.className='publication-access-dialog';dialog.setAttribute('aria-labelledby','publication-access-title');dialog.setAttribute('aria-describedby','publication-access-copy');
  const mark=document.createElement('span');mark.className='publication-access-mark';mark.textContent='!';mark.setAttribute('aria-hidden','true');
  const title=document.createElement('h2');title.id='publication-access-title';title.textContent=status==='pending'?'Tu identidad está en revisión':'Primero verifica tu identidad';
  const copy=document.createElement('p');copy.id='publication-access-copy';copy.textContent=status==='pending'?'Ya recibimos tu solicitud. Nuestro equipo debe aprobar tu identidad y mayoría de edad antes de que puedas publicar.':'Para publicar fotos, videos, historias o textos, primero necesitamos comprobar tu identidad y que tienes 18 años cumplidos.';
  const detail=document.createElement('p');detail.className='publication-access-detail';detail.textContent='Puedes ir ahora a tu verificación o hacerlo en otro momento. Mientras tanto, puedes seguir explorando y conversando.';
  const actions=document.createElement('div'),later=document.createElement('button'),go=document.createElement('button');later.type=go.type='button';later.textContent='En otro momento';go.textContent='Ir a verificar';go.className='publication-access-primary';
  let finished=false;const finish=(navigate=false)=>{if(finished)return;finished=true;dialog.close();dialog.remove();document.body.style.overflow=overflow;if(navigate)window.dispatchEvent(new Event('clikiss-open-verification'));else requestAnimationFrame(()=>{if(previous?.isConnected)previous.focus({preventScroll:true});});resolve();};
  later.onclick=()=>finish();go.onclick=()=>finish(true);dialog.oncancel=event=>{event.preventDefault();finish();};dialog.onclose=()=>finish();dialog.onclick=event=>{const rect=dialog.getBoundingClientRect();if(event.target===dialog&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom))finish();};
  actions.append(later,go);dialog.append(mark,title,copy,detail,actions);document.body.append(dialog);dialog.showModal();later.focus();
 });
}

export function ensurePublicationAccess():Promise<boolean>{
 if(!pending)pending=(async()=>{const previous=document.activeElement as HTMLElement|null,state=await api<{approved:boolean;status:string}>('verification');if(state.approved)return true;await promptVerification(state.status,previous);return false;})().finally(()=>{pending=null;});
 return pending;
}
