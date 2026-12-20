# Etapa 3: cartera, beneficios y PayPal sandbox

## Dónde revisar

- Sitio: **Mi perfil → Mis centenarios**, o el acceso **Mis centenarios · sandbox** en el menú lateral. La URL `/?wallet=return` abre esa sección.
- Descubrimiento: **Filtros avanzados**, disponibles con Plus o con un pase de siete días. El filtro gratuito de una gema se conserva. Los criterios se aplican en SQL antes del límite, también en la búsqueda por ubicación, respetando bloqueos y privacidad.
- Backoffice: **Centenarios y pagos** (`/admin?section=commerce`), exclusivo para administración. Incluye carteras, pagos, compras, movimientos, eventos verificados y disputas; búsqueda, ordenación, paginación, progreso, errores y confirmaciones centradas.

## Saldo y catálogo

La economía de esta etapa está aislada en **sandbox**. Los centenarios y pagos son de prueba. No se transfieren ni se retiran; el servidor rechaza las rutas comerciales cuando `PAYPAL_ENVIRONMENT=live`. La preparación y las compras de la etapa 2 siguen sin abonar saldo: las nuevas órdenes de cartera usan tablas y referencias separadas.

| Producto | Centenarios | Vigencia |
| --- | ---: | --- |
| Plus | 180 | 30 días; incluye filtros avanzados |
| Filtros avanzados | 40 | 7 días |
| Destacado | 30 | 30 minutos; **no se vende todavía**, requiere la visibilidad de etapa 4 |
| Like especial | 10 | Un envío |
| Cinco likes especiales | 40 | Cinco envíos |
| Personalización | 20 | 30 días |
| VIP por membresía | 1.000 | 30 días |
| VIP+ por membresía | 2.000 | 30 días |

Paquetes: 100/$50 MXN, 200/$100, 500/$250 y 1.000/$500. El navegador envía un ID; el servidor fija precio y moneda. No hay renovación automática.

- Los comprados no vencen; los promocionales vencen 90 días después del abono. Primero se gasta el promocional próximo a vencer.
- Plus y el pase no se cobran cuando los filtros ya están activos o incluidos. No se acumulan membresías simultáneas incompatibles.
- Los filtros avanzados permiten varias gemas, identidad vigente e interés compartido. No se cobra por las gemas ni por los filtros gratuitos existentes.
- El like especial entrega un aviso en campana/correo, aparece en los likes especiales recibidos y registra interés. Solo crea un match si el interés ya era mutuo. No salta los permisos del chat. Un envío por destinatario y protección contra bloqueos.
- La personalización permite cuatro acentos del perfil social. El color se deja de mostrar al terminar el beneficio o restringirse la cartera.
- VIP comprado exige identidad real vigente; las exenciones del equipo y los perfiles sintéticos no la sustituyen. Se muestra **Membresía**, separado de **Trayectoria**. No crea reseñas ni reputación. No se cobra por un nivel que ya se tiene por trayectoria. La mejora de exposición corresponde a etapa 4.

## Recompensas

- Primera identidad aprobada y vigente: **20**, una vez.
- Perfil completo y foto aprobada: **10**, una vez y con identidad vigente. Nombre, ubicación, género, descripción de al menos 20 caracteres, un interés y gema; foto pública aprobada conforme a las verificaciones existentes.
- Referido: **20 para cada persona**, cuando ambas tienen perfil completo, foto aprobada e identidad vigente. El código se registra durante las primeras 24 horas de la cuenta invitada, antes de verificarla, y pertenece a una cuenta anterior. Una invitación por cuenta; sin autorreferidos.
- Máximo **cinco invitaciones premiadas por mes para quien invita**, con mes de Ciudad de México. El límite se calcula sobre movimientos ya abonados: borrar una cuenta invitada no reinicia el cupo. Los pendientes elegibles pueden recibir el premio en otro mes.
- No se premian encuentros, reseñas ni calificaciones positivas. Las cuentas sintéticas no reciben recompensas de verificación/perfil.
- Los hitos se revisan también para las cuentas existentes verificadas. Los abonos tienen claves únicas y no se repiten al actualizar la página.

## Pagos y devoluciones

- Tabla de órdenes separada, propietario verificado, captura consultada a PayPal y comprobación de orden, referencia local, importe, moneda y captura. Una orden confirmada entrega un único abono, aunque lleguen llamadas simultáneas o se repita un webhook.
- Libro de movimientos persistente y lotes con origen/vencimiento. Las compras usan transacciones y un bloqueo por cartera; no permiten gastar el mismo saldo dos veces.
- La vuelta del navegador no acredita saldo por sí sola. El servidor reconcilia la respuesta del proveedor. Un trabajador recupera pagos aprobados sin retorno del navegador, capturas pendientes y devoluciones cuya respuesta se perdió.
- El webhook verifica la firma con PayPal antes de procesar y guarda únicamente identificador, tipo, recurso y fecha; no conserva el cuerpo con datos del pagador. Los eventos repetidos no repiten los efectos.
- **Devolver pago sandbox** devuelve el pago ficticio mediante PayPal y retira centenarios. Si ya se gastaron, registra deuda y suspende compras/beneficios hasta compensarla. Nuevos abonos comprados compensan primero esa deuda.
- **Reintegrar beneficio** revoca el beneficio y devuelve únicamente el saldo elegible con el vencimiento y origen originales. No devuelve dinero a PayPal. Los promocionales vencidos no se renuevan y los paquetes de likes ya utilizados requieren revisión en vez de reintegrarse automáticamente.
- Las decisiones administrativas requieren motivo, se auditan y notifican. No se permite aprobar la propia devolución ni retirar la propia restricción.
- Las disputas verificadas suspenden la cartera. Se consulta su estado a PayPal; una resolución a favor del comprador no libera el saldo antes de comprobar la devolución. Una liquidación parcial o ambigua permanece en revisión; el procedimiento comercial completo de disputas y producción se cierra en etapa 4.

## Migraciones, procesos y webhook público

Aplicar `npm run db:migrate`: migraciones **046** y **047**, después de las etapas anteriores. Reiniciar `npm run dev`/`npm start` incorpora `commerce-worker.mjs`: conciliación, recompensas y vencimientos. No hay intervalos HTTP de cartera en el navegador; usa WebSocket, foco, acciones y actualización manual. El trabajador ejecuta el mantenimiento en el servidor.

El webhook público se configura **después de desplegar esta versión**:

1. En la misma aplicación **Sandbox** de PayPal Developer → Apps & Credentials, añadir la URL HTTPS `https://clikiss.com/api/webhooks/paypal`.
2. Suscribir `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.PENDING`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, `CUSTOMER.DISPUTE.CREATED`, `CUSTOMER.DISPUTE.UPDATED` y `CUSTOMER.DISPUTE.RESOLVED`.
3. Guardar el ID de ese webhook en `PAYPAL_WEBHOOK_ID` del entorno privado y reiniciar el contenedor. No pegar secretos en el chat.
4. Realizar una transacción sandbox y comprobar su entrega HTTP 200 y el evento verificado en el backoffice. El simulador genérico no sustituye un evento real de la aplicación para la verificación por API.

La prueba local no publica una URL ni registra un webhook en la cuenta. **La entrega real del webhook está pendiente del despliegue y de configurar su ID**. Tampoco se ha probado aquí el inicio de sesión y autorización de la billetera PayPal; sí la tarjeta alojada.

## Validación

- `npm run test:stage3`: reglas SQL/libro, vencimientos, identidad VIP, seguridad, deuda/reintegros y disputas; API y navegador con proveedor simulado, concurrencia, autenticación, firma inválida/repetida, límites de referidos, recuperación del retorno perdido, vencimientos con aviso único, personalización y móvil/backoffice. Usa cuentas temporales y correo local, sin cargos reales.
- `npm run test:paypal:wallet`: prueba explícita contra **PayPal sandbox**, con tarjeta pública de prueba y cuenta temporal. Abona 100 centenarios ficticios, repite la captura para comprobar el abono único, devuelve los $50 MXN ficticios y verifica saldo cero. Elimina la cuenta local al terminar.
- Validación directa realizada el 16 de diciembre de 2026: autenticación, tarjeta alojada, creación/captura, abono único y devolución completa aceptados por PayPal sandbox; saldo final cero y sin deuda.
- Regresión de etapas anteriores, TypeScript, lint y compilación de producción.

Referencias oficiales: [verificación de webhooks](https://developer.paypal.com/api/rest/webhooks/rest/), [devoluciones](https://developer.paypal.com/api/payments/v2/captures-refund), [campos de tarjeta](https://developer.paypal.com/expanded/card-fields), [resultado de disputas](https://developer.paypal.com/api/customer-disputes/v1/definitions/dispute_outcome/).
