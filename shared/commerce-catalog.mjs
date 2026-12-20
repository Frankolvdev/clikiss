export const COMMERCE_PRODUCTS=Object.freeze([
 {id:'plus-30',name:'Plus',cost:180,days:30,benefit:'plus',description:'Filtros avanzados por 30 días. Sin volver a pagar filtros durante la vigencia.'},
 {id:'filters-7',name:'Filtros avanzados',cost:40,days:7,benefit:'filters',description:'Varias gemas, identidad verificada e intereses durante 7 días.'},
 {id:'featured-30m',name:'Destacado',cost:30,minutes:30,benefit:'featured',verification:true,description:'Refuerzo de visibilidad durante 30 minutos. No se acumula con VIP; se aplica el beneficio mayor. No garantiza impresiones, matches ni citas.'},
 {id:'special-like',name:'Like especial',cost:10,units:1,description:'Un aviso especial de interés. No obliga a responder ni abre un chat sin autorización.'},
 {id:'special-likes-5',name:'Cinco likes especiales',cost:40,units:5,description:'Cinco avisos especiales, para personas distintas.'},
 {id:'customization-30',name:'Personalización',cost:20,days:30,benefit:'customization',description:'Color de acento en su perfil social por 30 días.'},
 {id:'vip-30',name:'VIP por membresía',cost:1000,days:30,benefit:'vip',verification:true,description:'30 días con el 50% del refuerzo adicional de un destacado. No añade reseñas ni reputación ni garantiza resultados.'},
 {id:'vip-plus-30',name:'VIP+ por membresía',cost:2000,days:30,benefit:'vip-plus',verification:true,description:'30 días con el mismo refuerzo de un destacado. No necesita comprar otro destacado ni añade reseñas ni reputación.'},
]);
export class CommerceError extends Error{constructor(code,message,status=400){super(message);this.code=code;this.status=status;}}
export function commerceSandbox(env=process.env){if((env.PAYPAL_ENVIRONMENT??'sandbox')!=='sandbox')throw new CommerceError('SANDBOX_ONLY','Los cobros de producción todavía no están habilitados.',503);}
