import Link from 'next/link';
import {ArrowLeft,ArrowUp} from 'lucide-react';
import BrandLogo from './brand-logo';
import LegalNavigation from './legal-navigation';
import './terms-and-conditions/terms.css';
type Document={blocks:{type:string;text:string}[]};
function legalText(text:string){
 const parts=[],pattern=/https:\/\/[^\s]+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;let offset=0;
 for(const match of text.matchAll(pattern)){const index=match.index!,raw=match[0],value=raw.replace(/[.,;:)]+$/,'');parts.push(text.slice(offset,index));parts.push(<a key={index} href={value.startsWith('https://')?value:'mailto:'+value}>{value}</a>);parts.push(raw.slice(value.length));offset=index+raw.length;}
 parts.push(text.slice(offset));return parts;
}
export default function LegalDocument({document,label,current,archive=false}:{document:Document;label:string;current?:string;archive?:boolean}){
 const content=[];
 for(let index=0;index<document.blocks.length;index++){
  const block=document.blocks[index];
  if(block.type==='bullet'){const items=[];while(document.blocks[index]?.type==='bullet'){items.push(<li key={index} data-legal-block>{legalText(document.blocks[index].text)}</li>);index++;}index--;content.push(<ul key={'list-'+index}>{items}</ul>);continue;}
  if(block.type==='title')content.push(<h1 key={index} data-legal-block>{legalText(block.text)}</h1>);
  else if(block.type==='heading')content.push(<h2 key={index} id={block.text.startsWith('28.')?'commerce':undefined} data-legal-block>{legalText(block.text)}</h2>);
  else if(block.type==='subheading')content.push(<h3 key={index} data-legal-block>{legalText(block.text)}</h3>);
  else content.push(<p key={index} data-legal-block className={block.type==='brand'?'legal-document-brand':undefined}>{legalText(block.text)}</p>);
 }
 return <div className="legal-page" id="terms-top"><header className="legal-header"><Link href="/" aria-label="Clikiss, inicio"><BrandLogo/></Link><Link className="legal-return" href="/"><ArrowLeft size={16}/>Volver a Clikiss</Link></header><main className="legal-main"><LegalNavigation current={current}/>{archive&&<aside className="legal-archive-note">Esta es una versión histórica conservada sin cambios. Consulta los <Link href="/terms-and-conditions">Términos actuales</Link> para revisar las condiciones vigentes.</aside>}<article className="legal-document" aria-label={label}>{content}</article></main><footer className="legal-footer"><Link href="/">Volver al inicio</Link><a href="#terms-top">Volver arriba<ArrowUp size={15}/></a></footer></div>;
}
