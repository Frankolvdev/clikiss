import type {Metadata} from 'next';
import LegalDocument from '../legal-document';
import documents from '../../content/legal/documents.json';
export const metadata:Metadata={title:'Contenido y moderación | Clikiss',description:'Contenido permitido, consentimiento de participantes, revisión previa y solicitudes de retirada.',alternates:{canonical:'https://clikiss.com/content-policy'}};
export default function ContentPolicy(){return <LegalDocument document={documents['content-policy']} label="Política de Contenido, Participación y Moderación" current="content-policy"/>;}
