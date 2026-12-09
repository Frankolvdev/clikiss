import addressparser from 'nodemailer/lib/addressparser/index.js';
export async function platformName(db){
 const row=(await db.query('SELECT platform_name FROM application_settings WHERE id=true')).rows[0];
 const name=(row?.platform_name??'Clikiss').trim();
 if(!name||name.length>80||/[\r\n]/.test(name))throw Error('INVALID_PLATFORM_NAME');
 return name;
}
export function platformMailFrom(name,configured=process.env.MAIL_FROM??'cuentas@localhost'){
 if(/[\r\n]/.test(configured)||!name||/[\r\n]/.test(name))throw Error('INVALID_MAIL_FROM');
 const addresses=addressparser(configured,{flatten:true});
 if(addresses.length!==1||!addresses[0].address.includes('@'))throw Error('INVALID_MAIL_FROM');
 // The configured mailbox remains intact; its old display name never overrides the brand.
 return {name,address:addresses[0].address};
}
