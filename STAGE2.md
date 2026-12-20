# Etapa 2: encuentros, trayectoria y PayPal sandbox

## Dónde revisar

- Front: Mi perfil → Reseñas y VIP. Las personas con Ojo de tigre y verificación vigente pueden solicitar la confirmación de alguien de sus conversaciones. La otra persona puede confirmar con cualquier gema, pero ambas necesitan identidad vigente.
- Front: el perfil social conserva las reseñas antiguas y las reseñas nuevas ya liberadas. Cambiar de gema no borra el historial.
- Backoffice: Encuentros y VIP permite revisar progresos, restricciones e invalidaciones con motivo, permisos y revisión de versión. No permite conceder VIP manualmente ni revisar sus propios encuentros.
- Backoffice → Configuración → Preparación de pagos → Probar Expanded Checkout. Solo administradores; las órdenes pertenecen a quien las creó.

## Reglas implementadas

1. La primera solicitud confirma únicamente a su autor. La otra persona confirma por separado un encuentro no comercial. No se solicita evidencia íntima y la declaración no constituye comprobación independiente del encuentro.
2. Se genera una invitación en cada dirección solo después de ambas confirmaciones. Una invitación admite una opinión; no se puede revocar una invitación nueva para ocultar una opinión negativa.
3. Las opiniones permanecen privadas hasta que ambas personas respondan o pasen siete días desde la confirmación, y siempre requieren aprobación de moderación. El autor ve su texto y su estado; no ve la opinión privada de la otra persona.
4. Una relación entre dos personas cuenta una vez. Las solicitudes cerradas requieren revisión del equipo antes de repetirlas; los encuentros confirmados no se retiran unilateralmente después de recibir opiniones.
5. VIP requiere 30 días de cuenta, cinco personas distintas, promedio mínimo 4.5/5 y dos reseñas de los últimos seis meses. VIP+ requiere 90 días, quince personas, promedio 4.7/5 y cinco recientes. Los umbrales se comparan antes de redondear la cifra mostrada.
6. Se exige identidad real aprobada y vigente; las exenciones del equipo y las cuentas sintéticas no sustituyen esa verificación. No cuentan reseñas antiguas sin confirmación mutua, ocultas, rechazadas, de autores suspendidos o sin identidad vigente, ni encuentros invalidados. Las reseñas antiguas se conservan conforme a las reglas anteriores de visualización.
7. La antigüedad reciente se mide por el envío de la opinión. Volver a moderarla no la convierte en una experiencia reciente.
8. El nivel se deriva de los datos vigentes en cada lectura. El proceso `reputation-worker.mjs` revisa su cola, registra cambios y encola avisos de nivel y de nuevas reseñas publicadas. Los avisos usan la campana, WebSocket y la cola de correo existentes. No se consulta por intervalos desde el navegador; hay actualización al recuperar el foco y al vencer un plazo visible.
9. VIP por trayectoria se distingue expresamente de una futura compra. La visibilidad y la compra de niveles corresponden a las etapas siguientes.

## Pagos de prueba

Se usa PayPal Expanded Checkout con JavaScript SDK v6, campos de tarjeta alojados por PayPal y botón PayPal. La autenticación del SDK utiliza Client ID público; el Secret y los tokens REST permanecen en el servidor.

- Entorno fijo permitido: sandbox. El servidor rechaza `PAYPAL_ENVIRONMENT=live` en estas rutas.
- Variables privadas: `PAYPAL_ENVIRONMENT=sandbox`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`. Las claves deben pertenecer a la misma aplicación Sandbox en Apps & Credentials. La capacidad de tarjetas avanzada debe estar habilitada allí también.
- Inicializar verifica primero el par de credenciales contra PayPal sin devolver el access token. Luego el SDK comprueba la elegibilidad de tarjetas y PayPal para MXN.
- El navegador envía ID de paquete e identificador de solicitud; el servidor determina el precio y la moneda, conserva las claves de idempotencia y verifica titularidad de cada orden.
- La captura valida orden, referencia local, moneda, importe exacto e ID de captura. Repetir una captura completada devuelve su resultado guardado. Las pendientes se reconcilian con PayPal; no se capturan nuevamente.
- No se guardan números de tarjeta ni CVV en Clikiss. Los campos de tarjeta se montan desde el SDK de PayPal. Los datos de facturación se entregan al SDK.
- Una captura sandbox NO entrega centenarios ni modifica una cartera real. El abono, webhooks, compras de beneficios, reembolsos y producción continúan en etapas 3 y 4.
- Un `401 invalid_client` implica que PayPal no aceptó las credenciales sandbox; la presencia de variables por sí sola no acredita una conexión válida. No se reemplazan ni muestran claves durante las pruebas.

## Migraciones y arranque

La etapa añade las migraciones 039–045, después de la 038 de gemas. Ejecute `npm run db:migrate` antes de iniciar la nueva versión. No modifique migraciones ya aplicadas. La migración 045 evita que la eliminación de una cuenta intente volver a crear tareas de trayectoria para esa cuenta.

`npm run dev` y `npm start` incluyen ahora el proceso de revisión de trayectoria. Debe reiniciarse el conjunto de procesos para incorporar ese trabajador; recargar una página no inicia procesos nuevos.

## Validación

- `npm run test:stage2`: pruebas de reglas SQL, cliente de PayPal y flujo completo de API y navegador con cuentas temporales y un proveedor PayPal simulado local. Nunca usa las claves reales ni genera cobros.
- `npm run test:gems`: regresión de gemas, disponibilidad y verificación. Aísla las claves de PayPal para no cargar servicios externos.
- TypeScript, lint y compilación de producción.
- Las pruebas simuladas no sustituyen una transacción de extremo a extremo contra PayPal sandbox con credenciales y tarjetas de prueba aceptadas.
- `node scripts/test-paypal-live-sandbox.mjs`: prueba explícita contra PayPal sandbox, con una cuenta local temporal y una tarjeta pública de prueba. Requiere credenciales sandbox válidas; crea y captura una orden ficticia de 50 MXN, sin abonar centenarios. Elimina la cuenta local al finalizar y guarda únicamente indicadores de resultado en `.data/qa/paypal-sandbox/result.json`.

Validación directa realizada el 16 de diciembre de 2026: autenticación aceptada, orden creada, tres campos de tarjeta alojados cargados, botón PayPal presente y captura con tarjeta completada en sandbox. La prueba no incluye una autorización mediante la billetera PayPal ni pagos de producción.

Referencias oficiales consultadas:

- https://developer.paypal.com/sdk/js/set-up/
- https://developer.paypal.com/sdk/js/reference
- https://developer.paypal.com/expanded/card-fields
- https://developer.paypal.com/sandbox-testing/card-testing

Las pruebas del flujo usan un preload explícito (`qa-paypal-fetch.mjs`) solo en el servidor temporal, que redirige solicitudes sandbox a un receptor local. El código de la aplicación mantiene el host de PayPal fijo y no ofrece una variable para elegir un host arbitrario.
