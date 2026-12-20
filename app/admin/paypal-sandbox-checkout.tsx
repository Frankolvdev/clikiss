'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {send,ApiError} from '../api-client';
import {CENTENARIO_PACKAGES} from '../../shared/centenario-packages';
import './paypal-sandbox.css';
import {COMMERCE_TERMS_VERSION} from '../../shared/commerce-environment.mjs';
import {Coins,CreditCard,LockKeyhole} from 'lucide-react';

type CardSession={createCardFieldsComponent:(options:{type:string;placeholder:string;style:Record<string,unknown>})=>HTMLElement;submit:(id:string,options?:unknown)=>Promise<{state:string;data?:{orderId?:string}}>};
type PaymentSession={start:(options:{presentationMode:string},order:Promise<{orderId:string}>)=>Promise<void>;hasReturned?:()=>boolean;resume?:()=>Promise<void>};
type SDK={findEligibleMethods:(options:{currencyCode:string})=>Promise<{isEligible:(method:string)=>boolean}>;createCardFieldsOneTimePaymentSession:()=>CardSession;createPayPalOneTimePaymentSession:(callbacks:{onApprove:(data:{orderId:string})=>Promise<void>;onCancel:()=>void;onError:()=>void})=>PaymentSession};
type PaypalWindow=Window&{paypal?:{createInstance:(options:{clientId:string;components:string[];pageType:string;locale:string})=>Promise<SDK>}};
let sdkLoading:Promise<void>|undefined;
function loadSDK(environment='sandbox'){if((window as PaypalWindow).paypal)return Promise.resolve();if(sdkLoading)return sdkLoading;sdkLoading=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=environment==='live'?'https://www.paypal.com/web-sdk/v6/core':'https://www.sandbox.paypal.com/web-sdk/v6/core';script.async=true;const timer=setTimeout(()=>{script.remove();sdkLoading=undefined;reject(new Error('PayPal tardó demasiado en cargar.'));},15000);script.onload=()=>{clearTimeout(timer);resolve();};script.onerror=()=>{clearTimeout(timer);script.remove();sdkLoading=undefined;reject(new Error('No se pudo cargar PayPal. Revise su conexión e inténtelo de nuevo.'));};document.head.appendChild(script);});return sdkLoading;}

export default function PayPalSandboxCheckout({endpoint='admin/paypal-sandbox',creditBalance=false}:{endpoint?:string;creditBalance?:boolean}){
 const [pack,setPack]=useState<string>(CENTENARIO_PACKAGES[0].id),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[cards,setCards]=useState(false),[paypalAvailable,setPaypalAvailable]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[attempt,setAttempt]=useState(0),[pendingCapture,setPendingCapture]=useState('');
 const [environment,setEnvironment]=useState('sandbox'),[acceptTerms,setAcceptTerms]=useState(false);const consent=useRef(false),mode=useRef('sandbox');
 const [postal,setPostal]=useState(''),[billingCountry,setBillingCountry]=useState('MX');
 const number=useRef<HTMLDivElement>(null),expiry=useRef<HTMLDivElement>(null),cvv=useRef<HTMLDivElement>(null),paypalButton=useRef<HTMLDivElement>(null),card=useRef<CardSession|null>(null),active=useRef(false),processing=useRef(false),selected=useRef(pack),requestKey=useRef(crypto.randomUUID());
 const chosenPackage=CENTENARIO_PACKAGES.find(item=>item.id===pack)??CENTENARIO_PACKAGES[0];
 const money=(amount:number)=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(amount/100)+' MXN';
 useEffect(()=>{selected.current=pack;requestKey.current=crypto.randomUUID();},[pack]);
 const create=useCallback(()=>send<{orderId:string}>(endpoint,{action:'create',packageId:selected.current,requestKey:requestKey.current,acceptTerms:consent.current,termsVersion:COMMERCE_TERMS_VERSION}),[endpoint]);
 const capture=useCallback(async(orderId:string)=>{setPendingCapture(orderId);let result;try{result=await send<{state:string;credited:boolean}>(endpoint,{action:'capture',orderId});}catch(error){if(error instanceof ApiError&&error.code==='PAYPAL_PAYMENT_DECLINED'){setPendingCapture('');requestKey.current=crypto.randomUUID();}throw error;}if(!active.current)return;if(result.state==='completed'){setNotice(creditBalance&&result.credited?(mode.current==='sandbox'?'Pago sandbox confirmado. Los centenarios de prueba ya están en su cartera.':'Pago confirmado. Los centenarios ya están en su cartera.'):'Pago sandbox capturado correctamente. No se abona saldo real en esta etapa.');setPendingCapture('');requestKey.current=crypto.randomUUID();}else if(result.state==='pending')setNotice('PayPal dejó la captura pendiente. Consulte de nuevo su estado antes de iniciar otro pago.');else{setError('El pago de prueba fue rechazado. Puede iniciar otra prueba.');setPendingCapture('');requestKey.current=crypto.randomUUID();}window.dispatchEvent(new Event('clikiss-paypal-test-updated'));window.dispatchEvent(new Event('clikiss-wallet-updated'));},[endpoint,creditBalance]);
 useEffect(()=>{
  active.current=true;let disposed=false;
  async function setup(){
   try{
    const config=await send<{clientId:string;environment:string}>(endpoint,{action:'initialize'});if(disposed)return;
    if(!['sandbox','live'].includes(config.environment)||endpoint!=='wallet'&&config.environment!=='sandbox')throw new Error('Entorno de pago no permitido.');mode.current=config.environment;setEnvironment(config.environment);await loadSDK(config.environment);if(disposed)return;
    const sdk=await (window as PaypalWindow).paypal!.createInstance({clientId:config.clientId,components:['paypal-payments','card-fields'],pageType:'checkout',locale:'es-MX'});const methods=await sdk.findEligibleMethods({currencyCode:'MXN'});if(disposed)return;
    const eligible=methods.isEligible('advanced_cards');setCards(eligible);
    if(eligible){const session=sdk.createCardFieldsOneTimePaymentSession();card.current=session;for(const [type,root,placeholder] of [['number',number,'Número de tarjeta'],['expiry',expiry,'MM/AA'],['cvv',cvv,'CVV']] as const)root.current?.replaceChildren(session.createCardFieldsComponent({type,placeholder,style:{input:{fontSize:'16px',color:'#eee5ec',background:'#151218',fontFamily:'system-ui, sans-serif',padding:'0',border:'0',borderRadius:'0'},'.invalid':{color:'#ff9daf'}}}));}
    const paypalEligible=methods.isEligible('paypal');setPaypalAvailable(paypalEligible);
    if(paypalEligible){
     const session=sdk.createPayPalOneTimePaymentSession({onApprove:async data=>{try{await capture(data.orderId);}catch(error){if(active.current)setError((error as Error).message);}finally{processing.current=false;if(active.current)setBusy(false);}},onCancel:()=>{processing.current=false;if(active.current){setBusy(false);setNotice('Operación cancelada. Puede volver a intentarlo.');}},onError:()=>{processing.current=false;if(active.current){setBusy(false);setError('PayPal no pudo completar el pago. Puede reintentar.');}}});
     const button=document.createElement('paypal-button');button.setAttribute('aria-label',config.environment==='sandbox'?'Pagar con PayPal de prueba':'Pagar con PayPal');button.addEventListener('click',()=>{if(processing.current)return;processing.current=true;setBusy(true);setError('');setNotice('');void session.start({presentationMode:'auto'},create()).catch(()=>{if(active.current)setError('No se pudo iniciar el pago con PayPal.');}).finally(()=>{processing.current=false;if(active.current)setBusy(false);});});paypalButton.current?.replaceChildren(button);
    }
    setReady(true);
   }catch(error){if(!disposed)setError((error as Error).message);}
  }
  void setup();return()=>{disposed=true;active.current=false;card.current=null;for(const root of [number,expiry,cvv,paypalButton])root.current?.replaceChildren();};
 // Sessions use refs for the selected package and are disposed on unmount/retry.
 },[attempt,endpoint,capture,create]);
 async function payCard(){if(!card.current||processing.current)return;if(!/^[A-Za-z0-9 -]{3,12}$/.test(postal.trim())){setError('Escriba el código postal de facturación de la tarjeta.');return;}processing.current=true;setBusy(true);setError('');setNotice('');let authorized=false;try{const order=await create();const result=await card.current.submit(order.orderId,{billingAddress:{postalCode:postal.trim(),countryCode:billingCountry}});if(result.state==='succeeded'){authorized=true;await capture(result.data?.orderId??order.orderId);}else if(result.state==='canceled')setNotice('Autenticación cancelada. Puede reintentar.');else setError('No se pudo autorizar la tarjeta. Revise los campos e inténtelo de nuevo.');}catch(error){if(!authorized)setPendingCapture('');setError((error as Error).message);}finally{processing.current=false;if(active.current)setBusy(false);}}
 return <div className={`paypal-sandbox-test ${creditBalance?'paypal-customer-checkout':''}`}>
  <div className="paypal-checkout-heading"><span className="paypal-checkout-icon"><Coins size={24}/></span><div><span className="wallet-eyebrow">{creditBalance?'RECARGUE A SU RITMO':'PAGOS DE PRUEBA'}</span><h3>{creditBalance?'Añadir centenarios':environment==='sandbox'?'Probar Expanded Checkout':'Recargar centenarios'}</h3></div></div>
  <p className="paypal-checkout-intro">{creditBalance?'Elija su paquete y cómo quiere pagar. Una sola compra, sin suscripciones.':'Utilice cuentas y tarjetas de prueba de PayPal.'}</p>
  {environment==='sandbox'&&<p className="paypal-test-note">Modo de prueba · Use una cuenta o tarjeta de prueba. No se cobra dinero real.</p>}
  {creditBalance?<fieldset className="paypal-packages" disabled={busy||!!pendingCapture}><legend>1. Elija su paquete</legend><div className="paypal-package-grid">{CENTENARIO_PACKAGES.map(item=><label key={item.id} className={`paypal-package ${pack===item.id?'is-selected':''}`}><input type="radio" name="centenario-package" value={item.id} checked={pack===item.id} onChange={()=>setPack(item.id)}/><strong>{item.centenarios.toLocaleString('es-MX')}</strong><span>centenarios</span><b>{money(item.amountMinor)}</b></label>)}</div></fieldset>:<label>Paquete de prueba<select disabled={busy||!!pendingCapture} value={pack} onChange={event=>setPack(event.target.value)}>{CENTENARIO_PACKAGES.map(item=><option key={item.id} value={item.id}>{item.centenarios} centenarios · {money(item.amountMinor)}</option>)}</select></label>}
  <div className="paypal-order-total"><span>Recibirá <strong>{chosenPackage.centenarios.toLocaleString('es-MX')} centenarios{environment==='sandbox'?' de prueba':''}</strong></span><span>Total a pagar<strong>{money(chosenPackage.amountMinor)}</strong></span></div>
  {environment==='live'&&<label className="commerce-terms-check"><input type="checkbox" checked={acceptTerms} disabled={busy} onChange={event=>{setAcceptTerms(event.target.checked);consent.current=event.target.checked;}}/><span>Acepto las <a href="/terms-and-conditions#commerce" target="_blank" rel="noopener noreferrer">condiciones comerciales</a>, el precio y la vigencia informados.</span></label>}
  {environment==='live'&&!acceptTerms&&<p className="paypal-consent-hint">Marque la casilla para habilitar el pago.</p>}
  {creditBalance&&<h4 className="paypal-payment-title">2. Elija cómo pagar</h4>}
  {!ready&&!error&&<p role="status">Preparando el pago seguro…</p>}
  <div className="paypal-wallet-mount" ref={paypalButton} hidden={!paypalAvailable} aria-disabled={busy||!!pendingCapture||(environment==='live'&&!acceptTerms)} inert={busy||!!pendingCapture||(environment==='live'&&!acceptTerms)}/>
  {cards&&paypalAvailable&&<div className="paypal-method-divider"><span>o pague con tarjeta</span></div>}
  <div className="paypal-card-form" hidden={!cards}>
   <h4><CreditCard size={18}/> Tarjeta de crédito o débito</h4>
   <label>Número de tarjeta<div className="paypal-card-field" ref={number}/></label>
   <div className="paypal-card-row"><label>Vencimiento<div className="paypal-card-field" ref={expiry}/></label><label>Código de seguridad<div className="paypal-card-field" ref={cvv}/></label></div>
   <div className="paypal-card-row"><label>País de facturación<select disabled={busy} value={billingCountry} onChange={event=>setBillingCountry(event.target.value)}>{[["MX","México"],["US","Estados Unidos"],["CA","Canadá"],["ES","España"],["CO","Colombia"],["AR","Argentina"],["CL","Chile"],["PE","Perú"]].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label><label>Código postal de facturación<input disabled={busy} maxLength={12} value={postal} onChange={event=>setPostal(event.target.value)} autoComplete="billing postal-code" placeholder="Ej. 01000"/></label></div>
   <button type="button" className="paypal-pay-card" disabled={!ready||busy||!!pendingCapture||(environment==='live'&&!acceptTerms)} onClick={()=>void payCard()}>{busy?'Procesando…':`${environment==='sandbox'?'Pagar con tarjeta de prueba':'Pagar con tarjeta'} · ${money(chosenPackage.amountMinor)}`}</button>
   <p className="paypal-privacy"><LockKeyhole size={14}/> Datos de tarjeta procesados por PayPal. <a href="https://www.paypal.com/privacy" target="_blank" rel="noopener noreferrer">Privacidad</a></p>
  </div>
  {ready&&!cards&&<p>{paypalAvailable?'Puede completar su compra con el botón de PayPal. El pago directo con tarjeta no está disponible en esta sesión.':'No hay métodos de pago disponibles en este momento. Inténtelo más tarde.'}</p>}
  {pendingCapture&&<button type="button" disabled={busy} onClick={()=>{setBusy(true);setError('');void capture(pendingCapture).catch(error=>setError(error.message)).finally(()=>setBusy(false));}}>Consultar estado del pago</button>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  {!ready&&error&&<button type="button" onClick={()=>{setReady(false);setCards(false);setPaypalAvailable(false);setError('');setAttempt(value=>value+1);}}>Reintentar conexión</button>}
 </div>;
}
