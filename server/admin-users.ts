import 'server-only';
import {z} from 'zod';
import {hashPassword} from 'better-auth/crypto';
import {database} from './db';
import {allowRequest} from './access';
import {body,HttpError,json} from './http';
import {adminBulkDeleteSchema,adminUserSchema} from '../shared/admin-user-validation';
import {AdminUserError,listAdminUsers,saveAdminUser} from '../shared/admin-users.mjs';

export async function adminUsers(request:Request,actorId:string,role:string){
 if(request.method==='GET'){
  const params=new URL(request.url).searchParams,selection=params.get('selection')==='1';
  if(selection&&!['superadmin','admin'].includes(role))throw new HttpError(403,'Solo administración puede seleccionar cuentas para eliminarlas.');
  try{return json(await listAdminUsers(database(),params,selection?actorId:undefined));}catch(error){if(error instanceof AdminUserError)throw new HttpError(error.status,error.message);throw error;}
 }
 if(!['superadmin','admin'].includes(role))throw new HttpError(403,'Solo administración puede crear, editar o eliminar cuentas y cambiar contraseñas.');
 const input=await body(request,z.unknown());
 if(input&&typeof input==='object'&&'action' in input&&input.action==='bulk-delete'){
  if(!await allowRequest('admin-users-bulk',actorId,30))throw new HttpError(429,'Demasiadas eliminaciones. Espera un minuto antes de continuar.');
  const parsed=adminBulkDeleteSchema.safeParse(input);if(!parsed.success)throw new HttpError(400,'Revisa la selección, el motivo y la confirmación ELIMINAR.');
  const results=[];
  for(const target of parsed.data.targets){
   try{await saveAdminUser(database(),actorId,{action:'delete',userId:target.userId,version:target.version,confirmEmail:target.email.toLowerCase(),reason:parsed.data.reason},undefined,{bulk:true});results.push({id:target.userId,deleted:true});}
   catch(error){if(error instanceof AdminUserError){results.push({id:target.userId,deleted:false,missing:error.status===404,message:error.message});}else{console.error('Bulk account deletion failed');results.push({id:target.userId,deleted:false,message:'No se pudo eliminar esta cuenta. Actualiza la selección antes de reintentar.'});}}
  }
  return json({results});
 }
 if(!await allowRequest('admin-users-write',actorId,30))throw new HttpError(429,'Demasiados cambios. Espera un momento.');
 const parsed=adminUserSchema.safeParse(input);
 if(!parsed.success){const fieldErrors:Record<string,string>={};for(const issue of parsed.error.issues){const field=String(issue.path[0]??'form');fieldErrors[field]??=issue.message;}return json({message:'Revisa los campos indicados.',fieldErrors},400);}
 const value=parsed.data;
 const passwordHash='password' in value?await hashPassword(value.password):undefined;
 try{return json(await saveAdminUser(database(),actorId,value,passwordHash),value.action==='create'?201:200);}
 catch(error){if(error instanceof AdminUserError)return json({message:error.message,fieldErrors:error.field?{[error.field]:error.message}:{}},error.status);throw error;}
}
