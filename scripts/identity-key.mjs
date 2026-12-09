import {randomBytes} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {identityVaultKey} from '../shared/identity-vault.mjs';
const filename=process.argv.find(a=>a.startsWith('--env='))?.slice(6)??'.env.local';
if(!['.env.local','.env.production'].includes(filename))throw Error('Usa --env=.env.local o --env=.env.production desde la raíz del proyecto.');
const existing=await readFile(filename,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
const configured=existing.match(/^\s*IDENTITY_ENCRYPTION_KEY\s*=\s*["']?([^\s"'#]+)["']?\s*$/m)?.[1];
if(configured){identityVaultKey(configured);console.log('La clave de identidad ya está configurada. No se reemplazó.');}
else{const line='IDENTITY_ENCRYPTION_KEY='+randomBytes(32).toString('base64');if(/^\s*IDENTITY_ENCRYPTION_KEY\s*=\s*(?:["']["'])?\s*$/m.test(existing))await writeFile(filename,existing.replace(/^\s*IDENTITY_ENCRYPTION_KEY\s*=\s*(?:["']["'])?\s*$/m,line));else{if(/^\s*IDENTITY_ENCRYPTION_KEY\s*=/m.test(existing))throw Error('Existe una clave no válida. Corrígela sin reemplazar claves de archivos existentes.');await writeFile(filename,existing+'\n# Private identity vault key. Back up securely; never commit or expose it.\n'+line+'\n');}console.log('Clave privada creada en '+filename+'. No se muestra su valor. Conserva un respaldo seguro.');}
