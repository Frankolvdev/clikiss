// Fixed packages use server-authored prices; custom quantities use centenario-amount.mjs.
export const CENTENARIO_PACKAGES = [
 {id:'centenarios-100',centenarios:100,amountMinor:5000,currency:'MXN'},
 {id:'centenarios-200',centenarios:200,amountMinor:10000,currency:'MXN'},
 {id:'centenarios-500',centenarios:500,amountMinor:25000,currency:'MXN'},
 {id:'centenarios-1000',centenarios:1000,amountMinor:50000,currency:'MXN'},
] as const;
