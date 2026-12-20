export type UserTarget={id:string;name:string;email:string;version:string};
export function createUserSelection(){
 let value=new Map<string,UserTarget>();const listeners=new Set<()=>void>();
 return {subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},getSnapshot:()=>value,
  replace:(next:Map<string,UserTarget>)=>{value=next;for(const listener of listeners)listener();}
 };
}
export type UserSelection=ReturnType<typeof createUserSelection>;
