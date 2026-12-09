import type {Metadata} from 'next';
import LegalDocument from '../legal-document';
import document from './document.json';
export const metadata:Metadata={title:'Términos y Condiciones | Clikiss',description:'Condiciones de uso, verificación humana, Aventura y moderación de Clikiss.',alternates:{canonical:'https://clikiss.com/terms-and-conditions'}};
export default function TermsAndConditions(){return <LegalDocument document={document} label="Términos y Condiciones de Uso" current="terms-and-conditions"/>;}
