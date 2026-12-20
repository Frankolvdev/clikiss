'use client';
import {useId,type CSSProperties} from 'react';
import {Check} from 'lucide-react';
import GemArt from './gem-art';
import {GEMS,gemDetails,type Gem} from '../shared/gems';
import './gems.css';

export function GemBadge({gem}:{gem?:Gem|null}){
 const details=gemDetails(gem);
 if(!details)return null;
 return <span className="gem-badge" style={{'--gem-color':details.color} as CSSProperties} title={details.description}><GemArt gem={details.id} size="small"/>{details.name}</span>;
}

export function CurrentGemSummary({gem,compact=false}:{gem?:Gem|null;compact?:boolean}){
 const details=gemDetails(gem);
 return <span className={`gem-current-summary ${compact?'is-compact':''}`}><span className="gem-current-portrait" aria-hidden="true">{details?<GemArt gem={details.id} size={compact?'large':'hero'}/>:<span className="gem-empty-art">✦</span>}</span><span className="gem-current-copy"><small>Mi gema actual</small>{details?<GemBadge gem={details.id}/>:<strong>Elija su gema</strong>}<span className="gem-current-tagline">{details?.tagline??'Cuéntenos qué está buscando'}</span></span></span>;
}

export default function GemSelector({value,onChange,disabled=false}:{value:Gem|null;onChange:(gem:Gem)=>void;disabled?:boolean}){
 const name=useId();
 return <fieldset className="gem-selector" disabled={disabled}><legend>¿Qué busca en esta etapa?</legend><p className="gem-selector-help">Elija su gema. Es gratis y puede cambiarla desde su perfil cuando quiera.</p><div className="gem-grid">{GEMS.map(gem=><label className={`gem-choice ${value===gem.id?'is-selected':''}`} key={gem.id} style={{'--gem-color':gem.color} as CSSProperties}><input type="radio" name={name} value={gem.id} checked={value===gem.id} onChange={()=>onChange(gem.id)}/><span className="gem-choice-heading"><GemArt gem={gem.id}/><strong>{gem.name}</strong>{value===gem.id&&<Check size={17} aria-hidden="true"/>}</span><span className="gem-tagline">{gem.tagline}</span><span className="gem-description">{gem.description}</span></label>)}</div></fieldset>;
}

export function GemFilter({value,onChange,id='gem-filter'}:{value:Gem|null;onChange:(value:Gem|null)=>void;id?:string}){
 return <label className="gem-filter" htmlFor={id}><span>Gema que desea conocer</span><select id={id} value={value??''} onChange={event=>onChange((event.target.value||null) as Gem|null)}><option value="">Todas las gemas</option>{GEMS.map(gem=><option key={gem.id} value={gem.id}>{gem.name} · {gem.tagline}</option>)}</select><small>Buscar por una gema es gratis.</small></label>;
}
