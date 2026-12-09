export function identityTurn(challenge){return parseInt(String(challenge).slice(-1),16)%2?'derecha':'izquierda';}
export const IDENTITY_CAPTURE_MS=10000;
export function identityInstruction(challenge,protocol='guided-video-v2'){return protocol==='guided-video-v1'?`Mira al frente, gira lentamente la cabeza hacia tu ${identityTurn(challenge)} y vuelve al centro.`:'Mira al frente, gira despacio hacia tu derecha, luego hacia tu izquierda y vuelve al centro.';}
export function identityCapturePhase(elapsed){return elapsed<2000?{direction:'center',label:'Mira al frente'}:elapsed<5000?{direction:'right',label:'Gira hacia TU DERECHA'}:elapsed<8000?{direction:'left',label:'Gira hacia TU IZQUIERDA'}:{direction:'center',label:'Vuelve al centro'};}
