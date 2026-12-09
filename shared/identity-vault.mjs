import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
export function identityVaultKey(value=process.env.IDENTITY_ENCRYPTION_KEY){
 if(typeof value!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(value))throw Error('IDENTITY_VAULT_NOT_CONFIGURED');
 const key=Buffer.from(value,'base64');if(key.length!==32)throw Error('IDENTITY_VAULT_NOT_CONFIGURED');return key;
}
export function sealIdentity(bytes,context,key=identityVaultKey()){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(context));
 const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
}
export function openIdentity(bytes,context,key=identityVaultKey()){
 if(bytes.length<29)throw Error('INVALID_IDENTITY_EVIDENCE');
 const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));decipher.setAAD(Buffer.from(context));decipher.setAuthTag(bytes.subarray(12,28));return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]);
}
