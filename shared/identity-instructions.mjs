export function identityTurn(challenge){return parseInt(String(challenge).slice(-1),16)%2?'derecha':'izquierda';}
export function identityInstruction(challenge){return `Mira al frente, gira lentamente la cabeza hacia tu ${identityTurn(challenge)} y vuelve al centro.`;}
