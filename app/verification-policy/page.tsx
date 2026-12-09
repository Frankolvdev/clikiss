import type {Metadata} from 'next';
import LegalDocument from '../legal-document';
import documents from '../../content/legal/documents.json';
export const metadata:Metadata={title:'Verificación de identidad | Clikiss',description:'Revisión humana, mayoría de edad, video del rostro, correcciones y conservación de evidencias.',alternates:{canonical:'https://clikiss.com/verification-policy'}};
export default function VerificationPolicy(){return <LegalDocument document={documents['verification-policy']} label="Política de Verificación de Identidad y Mayoría de Edad" current="verification-policy"/>;}
