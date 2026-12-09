import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {adultOn,manualIdentityValidity} from '../shared/manual-identity.mjs';
import {sealIdentity,openIdentity,identityVaultKey} from '../shared/identity-vault.mjs';
const now=new Date('2026-12-08T12:00:00Z');
test('manual age verification uses the actual eighteenth birthday and rejects invalid dates',()=>{
 assert(adultOn('2008-12-08',now));assert(!adultOn('2008-12-09',now));assert(!adultOn('2015-01-01',now));assert(!adultOn('2000-02-30',now));assert(!adultOn('bad-date',now));assert(!adultOn('2010-03-01',new Date('2028-02-29')));
});
test('manual approval cannot authorize a minor, expired document or ambiguous expiry',()=>{
 assert.throws(()=>manualIdentityValidity('2015-01-01',null,true,now));assert.throws(()=>manualIdentityValidity('1990-01-01','2025-01-01',false,now));assert.throws(()=>manualIdentityValidity('1990-01-01',null,false,now));assert.throws(()=>manualIdentityValidity('1990-01-01','2027-01-01',true,now));
 assert.equal(manualIdentityValidity('1990-01-01','2027-01-01',false,now).toISOString(),'2027-01-01T23:59:59.000Z');assert.equal(+manualIdentityValidity('1990-01-01',null,true,now)-+now,365*86400000);
});
test('identity evidence and personal metadata are authenticated, encrypted and bound to their owner and slot',()=>{
 const key=randomBytes(32),plain=Buffer.from('synthetic sensitive identity fixture'),context='user:request:front';const sealed=sealIdentity(plain,context,key);assert(!sealed.includes(plain));assert.deepEqual(openIdentity(sealed,context,key),plain);assert.notDeepEqual(sealIdentity(plain,context,key),sealed);
 assert.throws(()=>openIdentity(sealed,'other-user:request:front',key));assert.throws(()=>openIdentity(sealed,'user:request:selfie',key));assert.throws(()=>openIdentity(sealed,context,randomBytes(32)));const tampered=Buffer.from(sealed);tampered[tampered.length-1]^=1;assert.throws(()=>openIdentity(tampered,context,key));assert.throws(()=>identityVaultKey(''));assert.throws(()=>identityVaultKey('not-a-key'));assert.deepEqual(identityVaultKey(key.toString('base64')),key);
});
