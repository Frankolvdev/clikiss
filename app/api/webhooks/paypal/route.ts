import {commerceWebhook} from '../../../../server/commerce-webhook';
import {failure} from '../../../../server/http';
export async function POST(request:Request){try{return await commerceWebhook(request);}catch(error){return failure(error);}}
