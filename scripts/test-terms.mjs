import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';

const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw Error('Local services only.');
const document=JSON.parse(await readFile(new URL('../app/terms-and-conditions/document.json',import.meta.url),'utf8'));
const expected=document.blocks.map(block=>block.text);
const prefixes={title:'# ',heading:'## ',subheading:'### ',bullet:'- '};
assert.equal((await readFile(new URL('../content/legal/terms-and-conditions.md',import.meta.url),'utf8')).replace(/\r\n/g,'\n'),document.blocks.map(block=>(prefixes[block.type]??'')+block.text).join('\n\n')+'\n');
assert.equal(document.blocks.filter(block=>block.type==='heading').length,27);
if(process.argv[2]){
 const original=JSON.parse(await readFile(new URL('../content/legal/archive/terms-and-conditions-2026-11-23-v1.json',import.meta.url),'utf8'));
 const source=process.argv[2];assert.equal(createHash('sha256').update(await readFile(source)).digest('hex'),original.sourceSha256);
 const extract=`import sys,zipfile,xml.etree.ElementTree as E,json
with zipfile.ZipFile(sys.argv[1]) as z: root=E.fromstring(z.read('word/document.xml'))
n={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
rows=[]
for p in root.find('w:body',n):
 if p.tag.endswith('}p'):
  text=''.join((e.text or '') if e.tag.endswith('}t') else '\\t' if e.tag.endswith('}tab') else '\\n' for e in p.iter() if e.tag.split('}')[-1] in ['t','br','cr','tab'])
  if text: rows.append(text)
print(json.dumps(rows,ensure_ascii=True))`;
 assert.deepEqual(original.blocks.map(block=>block.text),JSON.parse(execFileSync('python',['-c',extract,source],{encoding:'utf8'})),'The historical version must preserve every original paragraph');
}
await mkdir('.data/qa/terms',{recursive:true});
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL??'msedge',headless:true});
try{
 for(const [name,width,javascript] of [['desktop',1440,true],['mobile',390,true],['without-js',390,false]]){
  const context=await browser.newContext({viewport:{width,height:1000},javaScriptEnabled:javascript}),page=await context.newPage(),errors=[],authRequests=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(request.url().includes('/api/auth/'))authRequests.push(request.url());});
  const response=await page.goto(origin+'/terms-and-conditions',{waitUntil:'load'});assert.equal(response.status(),200);assert.equal(page.url(),origin+'/terms-and-conditions');
  assert.deepEqual(await page.locator('[data-legal-block]').allTextContents(),expected);
  assert.equal(await page.locator('.legal-document h1').innerText(),'TÉRMINOS Y CONDICIONES DE USO');assert.equal(await page.locator('.legal-document h2').count(),27);assert.equal(await page.locator('.account-overlay,.app-splash').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Legal page must fit the viewport');assert.deepEqual(authRequests,[]);assert.deepEqual(errors,[]);
  if(javascript){await page.screenshot({path:`.data/qa/terms/${name}.png`});await page.locator('.legal-footer').scrollIntoViewIfNeeded();await page.screenshot({path:`.data/qa/terms/${name}-end.png`});}
  await context.close();console.log(`Terms OK: ${name}, HTTP 200, full legal text, public direct URL.`);
 }
 for(const width of [1440,390]){
  const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage();
  await page.route('**/api/auth/get-session',route=>route.fulfill({json:null}));await page.route('**/api/v1/auth-options',route=>route.fulfill({json:{providers:{},requireEmailVerification:true}}));await page.route('**/api/v1/profiles',route=>route.fulfill({json:[]}));
  await page.goto(origin,{waitUntil:'domcontentloaded'});await page.locator('.app-splash').waitFor({state:'hidden',timeout:10000});
  const link=page.locator('.workspace-footer').getByRole('link',{name:'Términos y Condiciones',exact:true});await link.scrollIntoViewIfNeeded();assert(await link.isVisible());await link.click();await page.waitForURL(origin+'/terms-and-conditions');assert.deepEqual(await page.locator('[data-legal-block]').allTextContents(),expected);
  await context.close();console.log(`Terms footer OK: ${width}px, visible public link.`);
 }
}finally{await browser.close();}
