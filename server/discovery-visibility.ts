import 'server-only';
import {commerceSchema} from '../shared/commerce-environment.mjs';
import {database} from './db';
export function rankedDiscoverySql(candidates:string,projection:string,seedParameter:string){
 const schema=commerceSchema();
 return `WITH config AS(SELECT * FROM ${schema}.visibility_settings WHERE id),
 candidates AS(${candidates}),scored AS MATERIALIZED(
 SELECT c.id,COALESCE(${schema}.discovery_bonus(c.id),0) AS bonus,
 (('x'||substr(md5(c.id||${seedParameter}::text||floor(extract(epoch FROM now())/(60*s.rotation_minutes))::text),1,8))::bit(32)::bigint+1)::float8/4294967297.0 AS uniform
 FROM candidates c CROSS JOIN config s),
 numbered AS(SELECT *,row_number() OVER(PARTITION BY bonus=0 ORDER BY uniform,id) AS free_rank,count(*) OVER() AS total FROM scored),
 reserved AS(SELECT n.* FROM numbered n CROSS JOIN config s WHERE n.bonus=0 AND free_rank<=ceil(LEAST(total,100)*s.free_percent/100.0)),
 weighted AS(SELECT n.*,row_number() OVER(ORDER BY -ln(uniform)/(1+bonus),id) AS rank FROM numbered n WHERE NOT EXISTS(SELECT 1 FROM reserved r WHERE r.id=n.id)),
 choices AS(SELECT r.id,free_rank/(s.free_percent/100.0) AS position FROM reserved r CROSS JOIN config s
 UNION ALL SELECT w.id,(rank-1)/(1-s.free_percent/100.0)+1 AS position FROM weighted w CROSS JOIN config s WHERE rank<=100-(SELECT count(*) FROM reserved))
 SELECT result.* FROM choices choice JOIN LATERAL(${projection} WHERE p.user_id=choice.id) result ON true ORDER BY choice.position,result.id LIMIT 100`;
}
export async function recordSelections(rows:{visibilitySource?:string}[]){
 const schema=commerceSchema(),counts=new Map<string,number>();for(const row of rows){const source=row.visibilitySource??'free';counts.set(source,(counts.get(source)??0)+1);}
 if(!counts.size)return;
 try{const entries=[...counts];await database().query(`INSERT INTO ${schema}.visibility_daily(day,source,selections) SELECT CURRENT_DATE,key,value::bigint FROM jsonb_each_text($1::jsonb) ON CONFLICT(day,source) DO UPDATE SET selections=${schema}.visibility_daily.selections+EXCLUDED.selections`,[JSON.stringify(Object.fromEntries(entries))]);}catch{/* Metrics never prevent discovery. */}
}
