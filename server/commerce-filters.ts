import 'server-only';
import {z} from 'zod';
import {commerceDatabase as database} from './commerce-db';
import {HttpError} from './http';
import {GEM_IDS} from '../shared/gems';
export async function advancedFilters(request:Request,userId?:string){
 const params=new URL(request.url).searchParams;
 const gems=params.get('gems')?z.array(z.enum(GEM_IDS)).min(1).max(6).parse(params.get('gems')!.split(',')):null;
 const verified=params.get('verified')==='1',interest=params.get('interest')?z.string().trim().min(1).max(40).parse(params.get('interest')):null;
 if(gems||verified||interest){
  if(!userId||!(await database().query("SELECT wallet_has_benefit($1,'filters') AS allowed",[userId])).rows[0].allowed)throw new HttpError(403,'Los filtros avanzados necesitan Plus o un pase vigente.','FILTERS_REQUIRED');
 }
 return {gems,verified,interest};
}
