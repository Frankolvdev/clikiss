import type {Metadata} from 'next';
import LegalDocument from '../legal-document';
import documents from '../../content/legal/documents.json';
export const metadata:Metadata={title:'Aviso de Privacidad | Clikiss',description:'Datos personales, evidencias de identidad, conservación y derechos ARCO en Clikiss.',alternates:{canonical:'https://clikiss.com/privacy-policy'}};
export default function PrivacyPolicy(){return <LegalDocument document={documents['privacy-policy']} label="Aviso de Privacidad integral" current="privacy-policy"/>;}
