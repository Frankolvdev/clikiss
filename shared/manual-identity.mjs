export function adultOn(date,now=new Date()){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const born=new Date(date+'T00:00:00Z');if(!Number.isFinite(+born)||born.toISOString().slice(0,10)!==date)return false;
 const years=now.getUTCFullYear()-born.getUTCFullYear();return years>18||(years===18&&(now.getUTCMonth()>born.getUTCMonth()||(now.getUTCMonth()===born.getUTCMonth()&&now.getUTCDate()>=born.getUTCDate())));
}
export function manualIdentityValidity(birthDate,expiresOn,noExpiry,now=new Date()){
 if(!adultOn(birthDate,now))throw Error('ADULT_REQUIRED');
 let until=new Date(+now+365*86400000);
 if(noExpiry!==(expiresOn===null))throw Error('DOCUMENT_EXPIRY_REQUIRED');
 if(expiresOn!==null){const expiry=new Date(expiresOn+'T23:59:59Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)||!Number.isFinite(+expiry)||expiry.toISOString().slice(0,10)!==expiresOn||expiry<=now)throw Error('DOCUMENT_EXPIRED');if(expiry<until)until=expiry;}
 return until;
}
