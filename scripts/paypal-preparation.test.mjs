import assert from 'node:assert/strict';
import {test} from 'node:test';
import {paypalPreparation} from '../shared/paypal-config.mjs';

test('PayPal preparation defaults to sandbox and never enables checkout',()=>{
 const result=paypalPreparation({});
 assert.equal(result.environment,'sandbox');
 assert.equal(result.sandboxConfigurationReady,false);
 assert.equal(result.checkoutAvailable,false);
});
test('Diagnostics expose presence only; even complete credentials cannot enable charges',()=>{
 const result=paypalPreparation({PAYPAL_ENVIRONMENT:'sandbox',PAYPAL_CLIENT_ID:'private-client-id',PAYPAL_CLIENT_SECRET:'private-secret',PAYPAL_WEBHOOK_ID:'private-webhook'});
 assert.equal(result.sandboxConfigurationReady,true);
 for(const value of ['private-client-id','private-secret','private-webhook'])assert(!JSON.stringify(result).includes(value));
 assert.equal(result.checkoutAvailable,false);
 assert.equal(paypalPreparation({PAYPAL_ENVIRONMENT:'live',PAYPAL_CLIENT_ID:'x',PAYPAL_CLIENT_SECRET:'y'}).sandboxConfigurationReady,false);
 assert.equal(paypalPreparation({PAYPAL_ENVIRONMENT:'unexpected-value'}).environment,'invalid');
});
