let adminRequestId=0;
export class ApiError extends Error{constructor(message:string,public status:number,public code?:string){super(message);this.name='ApiError';}}
export async function adminFetch(path:string,options:RequestInit={}){
 const id=++adminRequestId,tracked=typeof window!=='undefined'&&path.startsWith('/api/v1/admin/');
 const notify=(phase:string)=>{if(tracked)window.dispatchEvent(new CustomEvent('clikiss-admin-activity',{detail:{id,phase,mutation:(options.method??'GET')!=='GET'}}));};
 notify('start');try{return await fetch(path,options);}finally{notify('end');}
}
export async function api<T>(path:string,options:RequestInit&{background?:boolean}={}):Promise<T>{
 const {background,...requestOptions}=options;
 const response=await (background?fetch:adminFetch)(`/api/v1/${path}`,{...requestOptions,credentials:'same-origin',cache:'no-store',headers:{...(options.body instanceof FormData?{}:{'Content-Type':'application/json'}),...options.headers}});
 if(!response.ok){if(response.status===401)window.dispatchEvent(new Event('conecta-auth-required'));const error=await response.json().catch(()=>null);throw new ApiError(error?.message??'No se pudo completar la solicitud.',response.status,error?.code);}
 return response.json();
}
export function send<T>(path:string,data:unknown,method='POST'){return api<T>(path,{method,body:JSON.stringify(data)});}
