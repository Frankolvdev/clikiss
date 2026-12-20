export const MIN_CUSTOM_CENTENARIOS = 40;
export const MAX_CUSTOM_CENTENARIOS = 100000;
export const CENTENARIO_PRICE_MINOR = 50;

/** Prices are calculated in integer MXN cents, never supplied by the browser.
 * @param {unknown} amount
 */
export function customCentenarioPackage(amount) {
 if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<MIN_CUSTOM_CENTENARIOS||amount>MAX_CUSTOM_CENTENARIOS)return null;
 return {id:'custom',centenarios:amount,amountMinor:amount*CENTENARIO_PRICE_MINOR,currency:'MXN'};
}
