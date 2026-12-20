import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {LEGAL_DOCUMENTS,LEGAL_CONTACT_EMAIL} from '../shared/legal-versions.mjs';
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw Error('Local services only.');
const documents=JSON.parse(await readFile('content/legal/documents.json','utf8'));
for(const {slug,version} of LEGAL_DOCUMENTS){const source=(await readFile(`content/legal/${slug}.md`,'utf8')).replace(/\r\n/g,'\n'),document=documents[slug],prefix={title:'# ',heading:'## ',subheading:'### ',bullet:'- '};assert.equal(document.version,version);assert.equal(document.sourceSha256,createHash('sha256').update(source).digest('hex'));assert.equal(document.blocks.map(block=>(prefix[block.type]??'')+block.text).join('\n\n')+'\n',source);assert(source.includes(LEGAL_CONTACT_EMAIL));}
assert.equal(documents['terms-and-conditions'].blocks.filter(block=>block.type==='heading').length,28);
const previous=JSON.parse(await readFile('content/legal/archive/terms-and-conditions-2026-12-09-v2.json','utf8'));
assert.deepEqual(documents['terms-and-conditions'].blocks.filter(block=>block.type==='heading').slice(0,27),previous.blocks.filter(block=>block.type==='heading'),'The commercial appendix must preserve the existing 27 clause headings.');
const previousSource=(await readFile('content/legal/archive/2026-12-09/terms-and-conditions.md','utf8')).replace(/\r\n/g,'\n');assert.equal(createHash('sha256').update(previousSource).digest('hex'),previous.sourceSha256);
const archive=JSON.parse(await readFile('content/legal/archive/terms-and-conditions-2026-11-23-v1.json','utf8'));
await mkdir('.data/qa/legal',{recursive:true});const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 for(const [name,width,javascript] of [['desktop',1440,true],['mobile',390,true],['no-js',390,false]]){
  const context=await browser.newContext({viewport:{width,height:1000},javaScriptEnabled:javascript}),page=await context.newPage(),errors=[],auth=[];page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(request.url().includes('/api/auth/'))auth.push(request.url());});
  for(const {slug,title} of LEGAL_DOCUMENTS){const response=await page.goto(origin+'/'+slug);assert.equal(response.status(),200);assert.deepEqual(await page.locator('[data-legal-block]').allTextContents(),documents[slug].blocks.map(block=>block.text));assert.equal(await page.locator('.legal-document h1').count(),1);assert.equal(await page.locator('.app-splash,.account-dialog').count(),0);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.equal(await page.locator('.legal-navigation').getByRole('link',{name:title,exact:true}).getAttribute('aria-current'),'page');assert.equal(await page.locator('.legal-navigation a[href="mailto:'+LEGAL_CONTACT_EMAIL+'"]').count(),1);if(javascript&&slug==='privacy-policy')await page.screenshot({path:`.data/qa/legal/privacy-${name}.png`});}
  const historical=await page.goto(origin+'/terms-and-conditions/versions/2026-11-23');assert.equal(historical.status(),200);assert.deepEqual(await page.locator('[data-legal-block]').allTextContents(),archive.blocks.map(block=>block.text));assert.deepEqual(errors,[]);assert.deepEqual(auth,[]);await context.close();
 }
 const context=await browser.newContext(),page=await context.newPage();await page.route('**/api/auth/get-session',route=>route.fulfill({json:null}));await page.route('**/api/v1/auth-options',route=>route.fulfill({json:{providers:{},requireEmailVerification:false}}));await page.route('**/api/v1/profiles',route=>route.fulfill({json:[]}));await page.goto(origin);await page.locator('.app-splash').waitFor({state:'hidden'});for(const {slug} of LEGAL_DOCUMENTS)assert.equal(await page.locator('.workspace-footer a[href="/'+slug+'"]').count(),1);
 await page.getByRole('button',{name:'Crear cuenta',exact:true}).click();for(const slug of ['terms-and-conditions','privacy-policy'])assert.equal(await page.getByRole('dialog').locator('a[href="/'+slug+'"]').count(),1);await context.close();
 console.log('PASS: five complete versioned legal documents and original historical text, source hashes, public URLs without login/JavaScript, responsive layout, legal contact and cross-links, footer and registration links.');
}finally{await browser.close();}
