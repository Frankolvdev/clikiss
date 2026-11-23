import type {Metadata} from 'next';
import Link from 'next/link';
import {ArrowLeft,ArrowUp} from 'lucide-react';
import BrandLogo from '../brand-logo';
import document from './document.json';
import './terms.css';

export const metadata:Metadata={
 title:'Términos y Condiciones | CliKiss',
 description:'Términos y Condiciones de Uso de Clikiss.',
};

export default function TermsAndConditions(){
 const content=[];
 for(let index=0;index<document.blocks.length;index++){
  const block=document.blocks[index];
  if(block.type==='bullet'){
   const items=[];
   while(document.blocks[index]?.type==='bullet'){
    items.push(<li key={index} data-legal-block>{document.blocks[index].text}</li>);index++;
   }
   index--;content.push(<ul key={`list-${index}`}>{items}</ul>);continue;
  }
  if(block.type==='title')content.push(<h1 key={index} data-legal-block>{block.text}</h1>);
  else if(block.type==='heading')content.push(<h2 key={index} data-legal-block>{block.text}</h2>);
  else if(block.type==='subheading')content.push(<h3 key={index} data-legal-block>{block.text}</h3>);
  else content.push(<p key={index} className={block.type==='brand'?'legal-document-brand':undefined} data-legal-block>{block.text}</p>);
 }
 return <div className="legal-page" id="terms-top">
  <header className="legal-header"><Link href="/" aria-label="CliKiss, inicio"><BrandLogo/></Link><Link className="legal-return" href="/"><ArrowLeft size={16}/>Volver a Clikiss</Link></header>
  <main className="legal-main"><article className="legal-document" aria-label="Términos y Condiciones de Uso">{content}</article></main>
  <footer className="legal-footer"><Link href="/">Volver al inicio</Link><a href="#terms-top">Volver arriba<ArrowUp size={15}/></a></footer>
 </div>;
}
