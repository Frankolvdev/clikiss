# Etapa 4: visibilidad y preparación del lanzamiento

## Implementado

- Destacado por 30 centenarios y 30 minutos, con identidad real vigente, perfil público y foto aprobada. El servidor no vende un destacado cuando ya existe un refuerzo igual o mayor, ni cuando la distribución promocionada está desactivada.
- Peso base 1. Con la configuración inicial, el destacado añade 2, VIP añade 1 y VIP+ añade 2. VIP recibe el 50% del **adicional** del destacado; no significa 50% de impresiones garantizadas. Se usa el mayor beneficio vigente, sin sumarlos.
- Una reserva inicial del 25% de los resultados para perfiles sin refuerzo cuando existen suficientes candidatos, intercalada entre los resultados ponderados. El resto también admite perfiles gratuitos. La selección rota por persona y bloque temporal, sin duplicados, y se realiza antes de limitar a 100 resultados.
- La búsqueda conserva gemas, intereses, identidad solicitada, radio, disponibilidad, bloqueos, perfiles ocultos y suspensión. No se publican coordenadas adicionales ni se amplía el radio para promocionar a alguien.
- Los niveles por trayectoria usan su estado calculado por el trabajador; una tarea pendiente invalida el refuerzo cacheado hasta revisarlo. Identidad, fotografía y restricciones vigentes se vuelven a comprobar. El nivel mostrado no se convierte en una compra ni añade reseñas.
- Backoffice → Centenarios y pagos: configuración de refuerzo, reserva gratuita y rotación con revisión de versión y motivo. Métricas agregadas de selecciones devueltas por la API; no son impresiones visibles ni personas únicas.
- La administración no puede apagar ni reducir el refuerzo mientras existan destacados pagados vigentes; primero deben terminar o reembolsarse. La compra y el cambio de configuración se coordinan mediante bloqueos para evitar una venta simultánea al apagado.
- Vencimientos efectivos en las consultas, avisos únicos, conciliación de pagos y devoluciones, reintentos con espera, y revisión administrativa de liquidaciones ambiguas de disputas ya cerradas por PayPal. Una revisión no permite crear saldo manual ni cerrar una disputa que PayPal mantiene abierta.
- El reintegro de una compra antigua conserva cualquier renovación posterior del mismo beneficio. Los avisos administrativos de cartera también usan la separación entre producción y pruebas y omiten destinatarios cuya cuenta fue eliminada.

## Separación de producción y pruebas

Las tablas de etapas anteriores en `public` siguen siendo sandbox. `commerce_live` contiene una economía de producción **inicialmente vacía**: carteras, movimientos, órdenes, beneficios, códigos de referido y configuración separados. Sus referencias internas apuntan a sus propias carteras; ninguna migración copia el saldo, pagos, regalos o membresías ficticios a producción.

Las cuentas, la verificación y la trayectoria reales son compartidas por la plataforma. Los hitos promocionales legítimos se calculan una vez por economía. Los avisos comerciales también distinguen entornos para no perder una notificación de producción por un evento anterior de prueba.

Eliminar una cuenta cierra su cartera de producción y retira el acceso al sitio, conservando los registros comerciales necesarios para conciliaciones y reclamaciones. El backoffice identifica los registros sin cuenta como «Cuenta eliminada» y puede gestionar sus devoluciones. No se permite reabrir esa cartera. Una baja de un destinatario tampoco devuelve likes especiales ya utilizados.

## Activación de pagos reales

La persona titular confirmó en esta conversación la aprobación de PayPal para Clikiss como servicio de citas el 17 de diciembre de 2026. Esa confirmación no se sustituye por el éxito de una prueba sandbox. Conviene conservar la referencia o comunicación de PayPal en el archivo administrativo privado.

La configuración de producción requiere:

```dotenv
PAYPAL_ENVIRONMENT=live
PAYPAL_CLIENT_ID=credencial_de_la_aplicacion_live
PAYPAL_CLIENT_SECRET=secreto_de_la_misma_aplicacion_live
PAYPAL_WEBHOOK_ID=id_del_webhook_live
COMMERCE_TERMS_VERSION=commerce-2026-12-17-v1
COMMERCE_PAYMENTS_ENABLED=false
APP_URL=https://clikiss.com
```

Los ejemplos no contienen credenciales. Mantenga `COMMERCE_PAYMENTS_ENABLED=false` mientras revisa el despliegue. El servidor exige activación explícita, HTTPS, claves e ID de webhook y la versión comercial vigente para iniciar nuevos pagos live. Las compras con saldo exigen aceptación expresa de esas condiciones, registrada en el servidor. Las capturas ya realizadas pueden conciliarse y abonarse aun si se desactivan nuevos pagos; el interruptor no borra obligaciones ni realiza nuevas capturas.

Los hosts REST y SDK se seleccionan mediante una lista fija de sandbox/live. La ruta antigua de pruebas de administración permanece exclusivamente sandbox y no puede realizar pagos live.

El webhook es `https://clikiss.com/api/webhooks/paypal`, registrado en la **misma aplicación live**. Eventos: `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.PENDING`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED`, `CUSTOMER.DISPUTE.CREATED`, `CUSTOMER.DISPUTE.UPDATED` y `CUSTOMER.DISPUTE.RESOLVED`.

La recepción verificada se vincula al entorno y a la configuración actual de aplicación/webhook. Un evento simulado de una prueba o la evidencia de otra aplicación no marca como validado el webhook real actual.

## Documentos y consentimiento

Se conservó íntegramente la versión legal previa en `content/legal/archive/2026-12-09/`. Los términos históricos de esa fecha están en `/terms-and-conditions/versions/2026-12-09`; la versión original de noviembre continúa disponible.

Los cinco documentos públicos se actualizaron con las condiciones de centenarios, recompensas, vigencia, visibilidad, datos de pago y reclamaciones. La sección comercial es `/terms-and-conditions#commerce`. La aceptación comercial se registra por versión y no modifica el resultado de la verificación de identidad. Las compras son únicas y sin renovación automática; no hay pagos a usuarios, retiro ni transferencia de centenarios.

## Despliegue revisable

Migraciones de esta etapa y su revisión: **048–057**. Ejecute `npm run db:migrate` antes de iniciar la nueva versión. No edite migraciones ya aplicadas. Las migraciones 054 y 055 añaden eventos privados para actualizar procesamiento, participantes e identidad en el centro de publicaciones, sin consultas periódicas.

Las migraciones 056 y 057 añaden invalidaciones del muro público y sus vencimientos. El WebSocket existente `/realtime` admite el protocolo público `clikiss-public-v1`, de solo lectura y sin sesión: entrega únicamente avisos genéricos del muro, nunca mensajes, documentos, avisos personales ni datos de contenido pendiente. Las sesiones autenticadas conservan su protocolo con ticket de un solo uso y también reciben las invalidaciones públicas. No requiere otra ruta ni otro puerto de Nginx.

El muro deja de consultar cada 15 segundos: actualiza con eventos, reconexión, vuelta a la pestaña y un temporizador puntual para el siguiente vencimiento público. Las solicitudes se agrupan y se cancelan al cerrar la vista. Las historias y publicaciones se retiran cuando vence su identidad o evidencia, y al ocultarse, eliminarse o retirarse su consentimiento. El perfil social también actualiza su contenido abierto y cierra historias que dejan de estar disponibles.

Los filtros gratuitos de edad, género y ciudad se aplican antes de la distribución ponderada y del límite de 100, tanto en descubrimiento como al enviarse a ubicación. Se conservan la búsqueda de ciudad sin acentos, el alias CDMX y las reglas de privacidad. La interfaz evita rangos de edad invertidos.

Conexiones consulta perfiles sin decisiones previas mediante `unseen=1`, antes del límite y la distribución. Al quedar pocos candidatos de un lote que ya se ha evaluado, solicita los siguientes sin consultas periódicas. Ubicación admite el mismo filtro y conserva el área de la búsqueda al reponer resultados. El directorio general, Aventura, los likes guardados y las consultas directas mantienen su acceso habitual. Cambiar de experiencia retira los resultados geográficos de la modalidad anterior.

El botón existente «Ampliar búsqueda» restablece únicamente los descartes de la cuenta autenticada mediante `POST /api/v1/interests` con `kind: "reset-passes"`; conserva likes, matches y mensajes. Muestra progreso y sincroniza el cambio con las otras sesiones de esa cuenta. No requiere una migración adicional.

Las actualizaciones de actividad de la cuenta conservan los filtros elegidos en la sesión; las preferencias guardadas se cargan al iniciar sesión. Ampliar la búsqueda cancela cualquier búsqueda geográfica pendiente y cierra sus resultados anteriores.

El directorio se actualiza al recuperar la conexión, volver a la pestaña y recibir cambios privados de la cuenta. Una búsqueda del mapa ya realizada responde a esas señales conservando la zona y el radio confirmados; no aplica cambios todavía no enviados, no inicia búsquedas sin una selección previa y no usa consultas periódicas. «Ver todos los perfiles» cancela la petición y descarta sus respuestas tardías. Cambiar filtros básicos o avanzados retira los resultados geográficos anteriores.

Si se seleccionan gemas en los filtros avanzados, esa selección sustituye al filtro gratuito de una gema en Conexiones y Aventura. Al limpiar los criterios avanzados o perder su vigencia, se recupera la selección gratuita. La prueba local `npm run test:discovery:advanced` comprueba la combinación, el vencimiento y la suspensión por cartera congelada, usando únicamente saldo ficticio sandbox.

Se añade `deploy/release.sh` para actualizar una instalación existente. No se ejecutó en el servidor del usuario. Construye la imagen, respalda la base y los medios locales, migra, ejecuta la revisión de configuración, recrea solo `app` y comprueba salud. No activa pagos reales ni elimina bases o archivos. Si usa S3, confirme primero su respaldo externo y use `--external-media-backed-up`.

Ejemplo para la instalación que utiliza el archivo propio del servidor:

```bash
cd /home/projects/clikiss
git pull --ff-only
bash deploy/release.sh --project clikiss --env .env.production --compose compose.clouding.yaml
```

Si utiliza el Compose incluido en este repositorio, el archivo es `deploy/compose.production.yaml`. No cambie un archivo por otro sin revisar sus puertos y volúmenes: el servidor existente publica 5000/5001 y su Nginx ya utiliza esa asignación.

Respalde también, por un medio privado separado del repositorio, la configuración y `IDENTITY_ENCRYPTION_KEY`. Esa clave no debe reemplazarse al desplegar: es necesaria para abrir las evidencias cifradas existentes. El respaldo de medios locales incluye esas evidencias. El script no muestra ni copia secretos al repositorio.

La recuperación debe conservar el respaldo y la imagen previa; no se restaura automáticamente una base antigua sobre pagos nuevos. Ante un fallo, revise salud/logs, mantenga los pagos nuevos desactivados y haga una recuperación revisada de imagen y datos. Las migraciones son aditivas y no trasladan saldo entre economías.

## Comprobaciones

- `npm run test:stage4`: distribución estadística, reserva gratuita, elegibilidad y caducidad, aislamiento, bloqueo de pagos sin configuración, aceptación comercial versionada; navegador/API, controles del backoffice, filtros antes del límite, documentos públicos e históricos y modo live con pagos desactivados. No realiza solicitudes a PayPal live.
- `npm run test:stage3`, `npm run test:stage2`, `npm run test:gems`: regresión funcional.
- `npm run test:paypal:wallet`: tarjeta, abono único y devolución contra PayPal **sandbox**; usa una cuenta temporal.
- `npm run commerce:preflight`: diagnóstico privado sin valores de claves. `-- --live --authenticate` comprueba configuración live y autenticación, sin cobrar. Ejecútelo en el contenedor para usar su entorno efectivo.
- `npm run backup:local` y `npm run test:restore`: respaldo de base/medios y restauración en una base nueva aislada. La prueba verifica también las tablas y referencias de la economía live.
- TypeScript, lint, compilación, auditoría de dependencias y pruebas de documentos legales y arranque.

Next.js se actualizó de 16.4.0 a 16.4.6, con sus dependencias compatibles de seguridad. La auditoría posterior no reportó vulnerabilidades.

## Lo que requiere el servidor y una aprobación de activación

La implementación local no despliega, registra webhooks ni cobra dinero real. Falta colocar las credenciales live privadas y su Webhook ID en el servidor, desplegar la versión revisada, comprobar HTTPS/WebSocket y la entrega de un evento real, y autorizar una operación controlada de producción antes de abrir cobros al público. El inicio de sesión y autorización mediante la billetera PayPal y los casos 3DS aplicables deben validarse en ese entorno; las pruebas anteriores con tarjeta no acreditan por sí solas esos recorridos.

Referencias: [producción PayPal](https://developer.paypal.com/api/rest/production/), [SDK v6](https://developer.paypal.com/sdk/js/set-up/), [webhooks](https://developer.paypal.com/api/rest/webhooks/rest/), [Política de Uso Aceptable de PayPal México](https://www.paypal.com/mx/legalhub/paypal/acceptableuse-full).
