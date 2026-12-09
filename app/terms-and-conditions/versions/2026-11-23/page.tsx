import type {Metadata} from 'next';
import LegalDocument from '../../../legal-document';
import document from '../../../../content/legal/archive/terms-and-conditions-2026-11-23-v1.json';
export const metadata:Metadata={title:'Términos históricos: 23 de noviembre de 2026 | Clikiss',robots:{index:false,follow:true}};
export default function HistoricalTerms(){return <LegalDocument document={document} label="Términos y Condiciones históricos de 23 de noviembre de 2026" archive/>;}
