export const GEM_IDS = ['quartz','ruby','emerald','tiger-eye','brilliant','diamond'] as const;
export type Gem = typeof GEM_IDS[number];
export const GEMS: ReadonlyArray<{id:Gem;name:string;tagline:string;description:string;color:string}> = [
 {id:'quartz',name:'Cuarzo',tagline:'Sin prisa, con curiosidad',description:'Quiero conocer personas con calma y ver qué surge.',color:'#dfb3d8'},
 {id:'ruby',name:'Rubí',tagline:'Que nazca la chispa',description:'Busco romance, coqueteo y una conexión especial.',color:'#ff617c'},
 {id:'emerald',name:'Esmeralda',tagline:'Algo que pueda crecer',description:'Busco una relación estable y construir algo juntos.',color:'#67c9a5'},
 {id:'tiger-eye',name:'Ojo de tigre',tagline:'Química y libertad',description:'Busco Aventura y encuentros casuales consensuados. Mi disponibilidad requiere verificación.',color:'#e6b76b'},
 {id:'brilliant',name:'Brillante',tagline:'Compartamos un plan',description:'Busco compañía para salir, compartir planes y experiencias.',color:'#b2c5ff'},
 {id:'diamond',name:'Diamante',tagline:'Con intención de compromiso',description:'Busco una relación con intención de compromiso a largo plazo.',color:'#a8e2ec'},
];
export function isGem(value:unknown):value is Gem {return typeof value==='string' && GEM_IDS.some(id=>id===value);}
export function gemDetails(value:unknown){return GEMS.find(gem=>gem.id===value);}
