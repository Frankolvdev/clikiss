import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {chromium} from 'playwright';
import nextEnv from '@next/env';
nextEnv.loadEnvConfig(process.cwd(),true);
const origin=process.env.APP_URL??'http://localhost:3000';
if(!['localhost','127.0.0.1'].includes(new URL(origin).hostname)||!['localhost','127.0.0.1'].includes(new URL(process.env.DATABASE_URL).hostname))throw Error('Local services only.');
const db=new Pool({connectionString:process.env.DATABASE_URL}),ids=Array.from({length:135},()=>randomUUID()),tag='QA filters '+randomUUID();
let browser;
try{
 await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") SELECT id,$2,id||\'@example.test\',true,now(),now() FROM unnest($1::text[]) id',[ids,tag]);
 await db.query("INSERT INTO profiles(user_id,name,published,birth_date,gender,location) SELECT id,$2,true,CURRENT_DATE-interval '22 years','Hombre','Monterrey' FROM unnest($1::text[]) id",[ids,tag]);
 const initial=await fetch(origin+'/api/v1/profiles');assert.equal(initial.status,200);const listed=new Set((await initial.json()).map(row=>row.id)),target=ids.find(id=>!listed.has(id));assert(target);
 await db.query("UPDATE profiles SET birth_date=CURRENT_DATE-interval '42 years',gender='Mujer',location='Ciudad de México, México' WHERE user_id=$1",[target]);
 const params=new URLSearchParams({minAge:'35',maxAge:'50',gender:'Mujer',location:'CDMX'}),response=await fetch(origin+'/api/v1/profiles?'+params);assert.equal(response.status,200);const rows=await response.json();
 assert(rows.some(row=>row.id===target),'A matching profile outside the unfiltered 100 must be found by filtering before ranking and LIMIT.');
 assert(rows.every(row=>row.age>=35&&row.age<=50&&row.gender==='Mujer'&&row.location.includes('México')),'Basic filters must be enforced by SQL.');
 const accent=await fetch(origin+'/api/v1/profiles?'+new URLSearchParams({...Object.fromEntries(params),location:'ciudad de mexico'}));assert((await accent.json()).some(row=>row.id===target),'City matching must preserve accent-insensitive aliases.');
 for(const query of ['minAge=17','maxAge=100','minAge=50&maxAge=35','minAge=abc'])assert.equal((await fetch(origin+'/api/v1/profiles?'+query)).status,400);
 assert.equal((await fetch(origin+'/api/v1/profiles/'+target+'?minAge=99&maxAge=18')).status,200,'Direct profile lookup must not inherit discovery filters.');
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();await page.goto(origin);const filters=page.locator('.filter-panel');
 await filters.getByLabel('Desde').selectOption('35');await filters.getByLabel('Hasta').selectOption('25');
 assert.equal(await filters.getByLabel('Desde').inputValue(),'24','The lower bound must adjust to a supported option when the upper bound crosses it.');
 await filters.getByLabel('Desde').selectOption('35');assert.equal(await filters.getByLabel('Hasta').inputValue(),'35');await filters.getByLabel('Hasta').selectOption('50');
 const filteredResponse=page.waitForResponse(response=>{const url=new URL(response.url());return url.pathname==='/api/v1/profiles'&&url.searchParams.get('minAge')==='35'&&url.searchParams.get('maxAge')==='50'&&url.searchParams.get('gender')==='Mujer';});
 await page.locator('#gender-filter').selectOption('Mujer');const filtered=await filteredResponse;assert.equal(filtered.status(),200);assert((await filtered.json()).every(row=>row.age>=35&&row.age<=50&&row.gender==='Mujer'));
 console.log('PASS: age, gender and normalized city filters before ranking/LIMIT; a previously omitted match is found; invalid ranges rejected and direct lookup preserved.');
}finally{await browser?.close();await db.query('DELETE FROM "user" WHERE id=ANY($1::text[])',[ids]);await db.end();}
