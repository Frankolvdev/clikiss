"use client";
import {useId} from 'react';
import {Heart,Info,Sparkles} from 'lucide-react';
import './adventure-preference.css';
export default function AdventureChoices({value,onChange,disabled}:{value:boolean;onChange:(value:boolean)=>void;disabled:boolean}){
 const id=useId();
 return <fieldset className="adventure-choices" disabled={disabled}><legend>¿Te gustaría estar en Aventura?</legend><div className="adventure-choice-grid">{[
  {selected:true,title:'Sí, quiero Aventura',text:'Actívala al verificarme.',Icon:Sparkles,help:'Aparecerás en Aventura y podrás recibir mensajes directos sin esperar un match. Primero debemos aprobar tu identidad y confirmar que tienes 18 años o más. Guardaremos tu elección y se activará automáticamente al aprobarte.'},
  {selected:false,title:'Por ahora no',text:'Prefiero decidir después.',Icon:Heart,help:'Podrás explorar Clikiss y conectar mediante matches. No aparecerás en Aventura por esta elección. Si cambias de opinión, encontrarás la opción destacada en Mi perfil; para activarla también necesitarás verificar tu identidad.'},
 ].map(({selected,title,text,Icon,help})=><div key={String(selected)} className={`adventure-choice ${value===selected?'is-selected':''}`}><label><input type="radio" name="adventureOnRegistration" value={String(selected)} checked={value===selected} onChange={()=>onChange(selected)}/><Icon size={22}/><strong>{title}</strong><span>{text}</span></label><details><summary aria-label={`Más información: ${title}`} aria-controls={`${id}-${selected}`}><Info size={14}/>¿Cómo funciona?</summary><p id={`${id}-${selected}`}>{help}</p></details></div>)}</div><p className="adventure-choice-note">Tu elección es opcional y puedes cambiarla desde tu perfil.</p></fieldset>;
}
