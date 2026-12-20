import assert from 'node:assert/strict';
import {test} from 'node:test';
import {customCentenarioPackage} from '../shared/centenario-amount.mjs';
import {accountDestination,accountHref,noticeDestination} from '../shared/account-navigation.mjs';

test('Custom topups use exact integer prices and enforce both limits',()=>{
 assert.deepEqual(customCentenarioPackage(40),{id:'custom',centenarios:40,amountMinor:2000,currency:'MXN'});
 assert.equal(customCentenarioPackage(41).amountMinor,2050);
 assert.equal(customCentenarioPackage(100000).amountMinor,5000000);
 for(const value of [39,100001,0,-1,40.5,Infinity,NaN,'40','1e3',null,undefined,{},[]])assert.equal(customCentenarioPackage(value),null);
});

test('Account URLs preserve old links and distinguish wallet, identity and profile tabs',()=>{
 for(const [href,section,tab] of [
  ['/?wallet=return','wallet','information'],['/?verification=return','verification','information'],
  ['/?reputation=return','profile','reputation'],['/?section=profile&tab=social','profile','social'],
  ['/?section=profile&tab=publications','profile','publications'],['/?section=verification','verification','information'],
  ['/?section=wallet','wallet','information'],['/?section=invalid','discover','information'],
 ])assert.deepEqual(accountDestination(new URL(href,'https://example.test')),{section,tab});
 assert.equal(accountHref('profile','social'),'/?section=profile&tab=social');
 assert.equal(accountHref('verification'),'/?section=verification');
 assert.deepEqual(noticeDestination({kind:'media-approved',link:'/?verification=return'}),{section:'profile',tab:'publications'});
 assert.equal(noticeDestination({kind:'identity-approved',link:'/?verification=return'}).section,'verification');
 assert.equal(noticeDestination({kind:'wallet',link:'/?wallet=return'}).section,'wallet');
});
