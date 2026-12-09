import type {Metadata} from 'next';
import LegalDocument from '../legal-document';
import documents from '../../content/legal/documents.json';
export const metadata:Metadata={title:'Cookies y almacenamiento | Clikiss',description:'Cookies de sesión, preferencias locales y permisos del navegador en Clikiss.',alternates:{canonical:'https://clikiss.com/cookies-policy'}};
export default function CookiesPolicy(){return <LegalDocument document={documents['cookies-policy']} label="Política de Cookies y Almacenamiento del Navegador" current="cookies-policy"/>;}
