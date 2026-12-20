# Clikiss: plan aprobado en cuatro etapas

## 1. Gemas, Aventura y preparación de PayPal

- Seis intenciones gratuitas: Cuarzo, Rubí, Esmeralda, Ojo de tigre, Brillante y Diamante.
- Elección durante el registro por contraseña o en el estado de registro social. Los clientes antiguos pueden omitirla; se solicita desde Mi perfil, sin asignar intenciones arbitrarias.
- Selector visible en Mi perfil; guardar es inmediato, con progreso y errores recuperables. Las conversaciones y publicaciones se conservan.
- Ojo de tigre sustituye el switch de Aventura. La intención se guarda antes de verificar; la disponibilidad pública se calcula con la identidad vigente y las reglas existentes de publicación. Cambiar a otra gema desactiva Aventura.
- Migración `038_profile_gems.sql`: las cuentas que solicitaron Aventura conservan Ojo de tigre, incluso si esperan verificación. Las demás conservan gema nula hasta elegir. Un trigger mantiene coherencia con clientes y seeds antiguos que escriben `adventure_available`.
- Filtro gratuito de una gema en descubrimiento y ubicación. SQL aplica el filtro antes del límite de resultados; mantiene bloqueos, suspensión y privacidad. Preferencia guardable con las demás preferencias del perfil. Likes y conversaciones usan el directorio general.
- Etiquetas de gema en tarjetas, vista previa y perfil social. La gema no representa verificación ni una clasificación de valor personal.
- Backoffice > Configuración: preparación de PayPal Expanded Checkout / Advanced Credit and Debit Card Payments y cuatro paquetes de centenarios.
- Variables privadas: `PAYPAL_ENVIRONMENT=sandbox`, `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`. El panel devuelve presencia, nunca valores de credenciales. No solicita tokens, carga campos de tarjeta ni realiza cobros todavía. Tener variables presentes no valida la cuenta ni la capacidad ante PayPal.
- Prueba: `npm run test:gems` (PostgreSQL local y permisos para cerrar el servidor temporal). Incluye migración aislada, registro real, escritorio/móvil, aprobación humana, cambio de gema, vencimiento/revocación, filtros antes de LIMIT, ubicación, bloqueos y permisos de preparación de pagos. Los correos van a un receptor SMTP privado de prueba.

## 2. Reseñas, VIP por trayectoria y Checkout sandbox

- Confirmación independiente de encuentro no comercial por ambas personas; no constituye prueba independiente de que ocurrió.
- Reseñas mutuas, plazo de siete días y moderación; una persona distinta cuenta una vez para el nivel.
- VIP: 30 días de cuenta, cinco reseñas válidas, media 4.5/5 y dos recientes en seis meses. VIP+: 90 días, quince reseñas, media 4.7/5 y cinco recientes. Identidad vigente y sin sanciones graves vigentes confirmadas.
- Origen y progreso visibles; reseñas antiguas no se convierten automáticamente en encuentros confirmados.
- Backend de órdenes/captura en sandbox y campos seguros de tarjeta + PayPal. Usar documentación oficial vigente, elegibilidad, autenticación del pagador y pruebas 3DS cuando aplique. La ruta para tokens de navegador nunca entrega el secreto o access token del servidor.

## 3. Centenarios, catálogo, recompensas y abonos sandbox

Implementada en sandbox; operación, pruebas y configuración pendiente del webhook público en [STAGE3.md](STAGE3.md). Los cobros de producción y la mejora de visibilidad siguen en etapa 4.

- Cartera con movimientos persistentes, saldo comprado/promocional y control de duplicados.
- Paquetes: 100/$50 MXN, 200/$100, 500/$250 y 1,000/$500. Precios se toman del servidor por ID de paquete.
- Plus 30 días: 180; filtros siete días: 40; destacado 30 minutos: 30; like especial: 10; cinco: 40; personalización 30 días: 20 centenarios.
- VIP comprado 30 días: 1,000 centenarios; VIP+ 30 días: 2,000. Identidad vigente obligatoria; reseñas no obligatorias para comprar. Mostrar claramente origen por membresía o trayectoria; comprar no añade reseñas ni reputación ficticia. Sin renovación automática inicial.
- Recompensas: perfil completo y foto aprobada 10, primera verificación aprobada 20, referido que completa perfil y verificación 20 para cada persona (máximo cinco al mes). Una vez para perfil/verificación. Promocionales 90 días; comprados sin vencimiento. No transferibles ni retirables.
- Captura PayPal confirmada en servidor, validación de importe/moneda/propietario y entrega única; nunca abonar por una redirección o afirmación del navegador.
- Webhooks autenticados y reconciliación de pagos; administración de movimientos, reintegros y eventos repetidos. No cobrar otra vez filtros incluidos en Plus.

## 4. Visibilidad, producción y lanzamiento

Implementación y preparación de producción en [STAGE4.md](STAGE4.md). La activación real requiere el despliegue y la configuración privada revisada; no se convierte saldo sandbox a producción.

- VIP incluye 50% del refuerzo adicional de un destacado; VIP+ 100%, con parámetros configurables y pruebas de distribución. No garantiza impresiones, matches ni citas.
- No sumar refuerzos incompatibles. No vender destacados sin mejora efectiva al nivel activo. Mantener oportunidades de exposición para perfiles gratuitos.
- Vencimientos, notificaciones, compras, cancelaciones, fallos, duplicados, reembolsos y disputas; documentos legales y condiciones comerciales actualizados antes de cobrar.
- Validar modelo completo con la pasarela y pasar a credenciales de producción cuando corresponda. Pruebas móviles/escritorio, respaldo, migraciones y despliegue revisable.

## Referencias de PayPal para la preparación

- https://developer.paypal.com/studio/checkout/advanced
- https://developer.paypal.com/studio/checkout/advanced/getstarted
- https://developer.paypal.com/expanded/card-fields

La primera etapa prepara la configuración. La elección concreta de versión del SDK se verifica al construir Checkout; no se incrusta una versión antigua por anticipado.
