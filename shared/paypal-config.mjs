// Server-only caller: never serialize the input environment or credential values.
export function paypalPreparation(env=process.env){
 const environment=env.PAYPAL_ENVIRONMENT??'sandbox';
 const environmentValid=['sandbox','live'].includes(environment);
 const clientIdConfigured=Boolean(env.PAYPAL_CLIENT_ID?.trim());
 const clientSecretConfigured=Boolean(env.PAYPAL_CLIENT_SECRET?.trim());
 const webhookConfigured=Boolean(env.PAYPAL_WEBHOOK_ID?.trim());
 return {integration:'expanded-checkout',cardPayments:'advanced-credit-and-debit-card-payments',
  environment:environmentValid?environment:'invalid',currency:'MXN',
  clientIdConfigured,clientSecretConfigured,webhookConfigured,
  sandboxConfigurationReady:environment==='sandbox'&&clientIdConfigured&&clientSecretConfigured,
  sandboxCheckoutAvailable:environment==='sandbox'&&clientIdConfigured&&clientSecretConfigured,
  checkoutAvailable:false,
 };
}
