// Weighted exponential race. Larger weight means more chances, not guaranteed impressions.
export function visibilityWeight({bonus=0}={}){return 1+Math.max(0,bonus);}
export function weightedScore(uniform,bonus){return -Math.log(Math.min(1-Number.EPSILON,Math.max(Number.EPSILON,uniform)))/visibilityWeight({bonus});}
export function rankVisibility(candidates,{limit=100,freePercent=25}={}){
 const free=candidates.filter(item=>!item.bonus).sort((a,b)=>a.uniform-b.uniform).slice(0,Math.ceil(Math.min(limit,candidates.length)*freePercent/100));
 const ids=new Set(free.map(item=>item.id)),fraction=freePercent/100;
 const rest=candidates.filter(item=>!ids.has(item.id)).sort((a,b)=>weightedScore(a.uniform,a.bonus)-weightedScore(b.uniform,b.bonus)).slice(0,limit-free.length);
 return [...free.map((item,index)=>({item,position:(index+1)/fraction})),...rest.map((item,index)=>({item,position:index/(1-fraction)+1}))].sort((a,b)=>a.position-b.position).map(row=>row.item);
}
