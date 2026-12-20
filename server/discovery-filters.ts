import 'server-only';
import {z} from 'zod';

const schema=z.object({minAge:z.coerce.number().int().min(18).max(99).default(18),maxAge:z.coerce.number().int().min(18).max(99).default(99),gender:z.string().trim().max(40).default('Todos'),location:z.string().trim().max(100).default('')}).refine(value=>value.minAge<=value.maxAge);
export function unseenDiscovery(request:Request,ignore=false){return !ignore&&z.enum(['0','1']).parse(new URL(request.url).searchParams.get('unseen')??'0')==='1';}
export function basicDiscoveryValues(request:Request,ignore=false){
 const params=new URL(request.url).searchParams;
 const value=schema.parse(ignore?{}:Object.fromEntries(['minAge','maxAge','gender','location'].flatMap(key=>params.has(key)?[[key,params.get(key)]]:[])));
 const city=value.location.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().split(',')[0].trim().replace(/^cdmx$/,'ciudad de mexico');
 return [value.minAge,value.maxAge,value.gender==='Todos'?null:value.gender,city||null];
}
export function basicDiscoverySql(start:number){
 const city="translate(lower(btrim(split_part(p.location,',',1))),'áéíóúüñ','aeiouun')";
 return `COALESCE(EXTRACT(YEAR FROM age(p.birth_date))::int,18) BETWEEN $${start} AND $${start+1}
 AND ($${start+2}::text IS NULL OR p.gender=$${start+2})
 AND ($${start+3}::text IS NULL OR strpos(CASE WHEN ${city}='cdmx' THEN 'ciudad de mexico' ELSE ${city} END,$${start+3})>0)`;
}
