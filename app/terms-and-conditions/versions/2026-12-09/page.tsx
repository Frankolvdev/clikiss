import type {Metadata} from 'next';
import LegalDocument from '../../../legal-document';
import document from '../../../../content/legal/archive/terms-and-conditions-2026-12-09-v2.json';
export const metadata:Metadata={title:'Términos históricos: 9 de diciembre de 2026 | Clikiss',robots:{index:false,follow:true}};
export default function HistoricalTerms(){return <LegalDocument document={document} label="Términos y Condiciones históricos de 9 de diciembre de 2026" archive/>;}
