import Link from 'next/link';
import {LEGAL_CONTACT_EMAIL,LEGAL_DOCUMENTS} from '../shared/legal-versions.mjs';
export default function LegalNavigation({current}:{current?:string}){
 return <nav className="legal-navigation" aria-label="Documentos legales">{LEGAL_DOCUMENTS.map(document=><Link key={document.slug} href={'/'+document.slug} aria-current={current===document.slug?'page':undefined}>{document.title}</Link>)}<a href={'mailto:'+LEGAL_CONTACT_EMAIL}>Contacto legal</a></nav>;
}
