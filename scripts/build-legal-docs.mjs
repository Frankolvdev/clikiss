import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {LEGAL_DOCUMENTS,LEGAL_UPDATED_AT} from '../shared/legal-versions.mjs';
const documents={};
for(const document of LEGAL_DOCUMENTS){
 const sourcePath=`content/legal/${document.slug}.md`,source=(await readFile(sourcePath,'utf8')).replace(/\r\n/g,'\n');
 const blocks=source.trimEnd().split(/\n\s*\n/).map((paragraph,index)=>{
  if(paragraph.startsWith('### '))return {type:'subheading',text:paragraph.slice(4)};
  if(paragraph.startsWith('## '))return {type:'heading',text:paragraph.slice(3)};
  if(paragraph.startsWith('# '))return {type:'title',text:paragraph.slice(2)};
  if(paragraph.startsWith('- '))return {type:'bullet',text:paragraph.slice(2)};
  return {type:index===0&&paragraph==='CLIKISS'?'brand':'paragraph',text:paragraph};
 });
 if(blocks.filter(block=>block.type==='title').length!==1)throw Error('Expected exactly one legal title: '+sourcePath);
 documents[document.slug]={source:sourcePath,sourceSha256:createHash('sha256').update(source).digest('hex'),version:document.version,publishedAt:LEGAL_UPDATED_AT,blocks};
}
await writeFile('content/legal/documents.json',JSON.stringify(documents,null,2)+'\n');
await writeFile('app/terms-and-conditions/document.json',JSON.stringify(documents['terms-and-conditions'],null,2)+'\n');
console.log('Generated '+LEGAL_DOCUMENTS.length+' legal documents from canonical Markdown.');
