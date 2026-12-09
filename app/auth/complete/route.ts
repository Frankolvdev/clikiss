import {authDestination} from '../../../server/auth-destination';

export async function GET(request:Request){
 try{
  const destination=await authDestination(request),url=new URL(destination,process.env.APP_URL??request.url);
  return new Response(null,{status:303,headers:{Location:url.href,'Cache-Control':'no-store'}});
 }catch{
  return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Acceso a CliKiss</title><body style="background:#0b0b0c;color:#f5efea;font-family:Arial,sans-serif;padding:40px;line-height:1.7"><main><h1>No pudimos completar el acceso.</h1><p>Puedes volver a intentarlo sin escribir tu contraseña de nuevo.</p><a style="color:#e8bf46" href="/auth/complete">Reintentar</a><p><a style="color:#e8bf46" href="/">Volver a CliKiss</a></p></main></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
}
