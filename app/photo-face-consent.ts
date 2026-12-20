export type PublicationDeclaration={emails:string[];ownerConfirmed:true};
export function requestPublicationDeclaration():Promise<PublicationDeclaration|null>{
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='photo-face-consent';
  dialog.setAttribute('aria-labelledby','publication-declaration-title');
  const title=document.createElement('h2');title.id='publication-declaration-title';title.textContent='¿Quién aparece en este contenido?';
  const copy=document.createElement('p');copy.textContent='Tu identidad debe estar verificada antes de publicar. Todos los archivos de esta subida quedarán privados hasta que el equipo revise el contenido completo y las personas que aparecen.';
  const info=document.createElement('p');info.textContent='Si apareces únicamente tú, deja los correos vacíos. Si hay otras personas, añade los correos de sus cuentas de CliKiss. Cada una tendrá que verificar su identidad y aceptar su participación en cada archivo desde Mi perfil → Participaciones.';
  const emailLabel=document.createElement('label');emailLabel.className='publication-email-field';emailLabel.textContent='Correos de otras personas (uno por línea)';const emails=document.createElement('textarea');emails.rows=3;emails.maxLength=2600;emailLabel.append(emails);
  const label=document.createElement('label'),checkbox=document.createElement('input'),text=document.createElement('span');checkbox.type='checkbox';text.textContent='La declaración incluye a todas las personas que aparecen en estos archivos. Soy mayor de edad y tengo autorización para enviar este contenido a revisión.';label.append(checkbox,text);
  const actions=document.createElement('div'),cancel=document.createElement('button'),accept=document.createElement('button');cancel.type=accept.type='button';cancel.textContent='Cancelar';accept.textContent='Enviar a revisión';accept.disabled=true;checkbox.onchange=()=>{accept.disabled=!checkbox.checked;};
  const legal=document.createElement('p'),policy=document.createElement('a');policy.href='/content-policy';policy.target='_blank';policy.rel='noopener noreferrer';policy.textContent='Consulta las reglas de contenido, participantes y moderación';legal.append(policy);
  let settled=false;const finish=(value:PublicationDeclaration|null)=>{if(settled)return;settled=true;window.removeEventListener('clikiss-social-session-changed',cancelSession);emails.value='';checkbox.checked=false;dialog.close();dialog.remove();resolve(value);};
  const cancelSession=()=>finish(null);window.addEventListener('clikiss-social-session-changed',cancelSession);
  cancel.onclick=()=>finish(null);accept.onclick=()=>{if(checkbox.checked)finish({emails:emails.value.split(/[,;\n]/).map(s=>s.trim().toLowerCase()).filter(Boolean),ownerConfirmed:true});};dialog.oncancel=e=>{e.preventDefault();finish(null);};dialog.onclose=()=>finish(null);
  actions.append(cancel,accept);dialog.append(title,copy,info,emailLabel,label,legal,actions);document.body.append(dialog);dialog.showModal();cancel.focus();
 });
}
