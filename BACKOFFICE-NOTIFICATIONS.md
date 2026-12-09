# Notificaciones del backoffice

La campana del encabezado mantiene un historial persistente con contador de avisos sin leer, lectura individual, marcado de todos y navegación a la sección correspondiente. Cada integrante del equipo conserva su propio estado de lectura. Funciona en móvil y escritorio con el diseño existente.

## Eventos incluidos

| Evento | Cuándo se produce | Destino |
| --- | --- | --- |
| `user.registered` | Se crea una cuenta, con cualquier método de registro | Usuarios |
| `identity.started` | Se inicia una solicitud de identidad | Verificación de identidad |
| `identity.submitted` | Se envía el formulario completo a revisión | Verificación de identidad |
| `media.pending` | Una imagen o video queda listo para revisión, o vuelve a revisión por una nueva versión | Revisión de archivos |
| `text.pending` | Se crea o se vuelve a enviar un comentario o reseña pendiente | Revisión de textos |
| `report.created` | Se registra un reporte | Reportes |

Los avisos no copian identificaciones, selfies, fechas de nacimiento ni datos del formulario. Solo muestran el nombre visible de la cuenta, el tipo de evento y la fecha. Iniciar la verificación no significa que los documentos ya estén disponibles para revisar: el aviso de envío completo distingue ese momento.

Superadministradores, administradores y moderadores reciben los avisos anteriores. Soporte solo recibe registros y reportes, que corresponden a sus secciones autorizadas. Las cuentas de prueba importadas no aparecen en la campana. La API aplica los controles existentes de sesión, rol, correo, suspensión y segundo factor. Las notificaciones de moderación destinadas al usuario y su correo continúan funcionando por separado.

## Arquitectura y ampliación

`backoffice_notification_types` es el catálogo de tipos: título, cuerpo, sección y roles destinatarios. `backoffice_notifications` guarda una sola fila por evento, sin multiplicarla por cada administrador. `backoffice_notification_reads` guarda únicamente las lecturas individuales. Los índices cubren el historial, las lecturas y la eliminación por cuenta o evento.

Los disparadores escriben el evento dentro de la misma transacción que el cambio de negocio. Un rollback también descarta el aviso. La clave única `event_key` deduplica reintentos y distingue revisiones posteriores. No depende de que el navegador permanezca abierto ni requiere un proceso adicional.

Para ampliar el sistema, añade un tipo mediante una nueva migración y llama, dentro de la transacción del nuevo proceso:

```sql
SELECT emit_backoffice_notification(
 'tipo.registrado',
 'id-de-la-cuenta',
 'id-de-la-entidad',
 'tipo:id-de-la-entidad:revision'
);
```

La sección debe existir en la navegación del panel y los roles deben corresponder a sus permisos. Usa una clave estable por evento real; no incluyas datos privados en ella. El componente muestra nuevos tipos del catálogo sin añadir condiciones por cada uno.

La API entrega 30 avisos por página con cursor, sin paginar por desplazamientos. El marcado masivo usa el último identificador mostrado por el servidor; los eventos posteriores quedan sin leer. Desde la migración **034**, las campanas del front y del backoffice usan el WebSocket existente, sin consultas periódicas de sus bandejas. Se consultan al cargar, recibir cambios, reconectar y mediante acciones explícitas como abrir o actualizar la campana. Las consultas son cancelables y tienen límite de espera.

Los disparadores emiten `NOTIFY conecta_notifications` dentro de la transacción del evento o de su lectura. PostgreSQL lo entrega tras el commit; un rollback no emite el cambio. El servidor existente `scripts/realtime-server.mjs` escucha ese canal además de `conecta_chat`, agrupa ráfagas breves y envía señales `notification` o `admin-notification` por la misma conexión de cada navegador. Las señales no contienen texto, documentos, correos ni identificadores de terceros. Cada bandeja obtiene sus datos mediante su API autorizada. Las lecturas notifican también a las otras pestañas del mismo usuario.

Antes de entregar una señal se comprueba la sesión, su vigencia, suspensión y, para backoffice, el rol, el correo confirmado y el segundo factor cuando corresponda. Las conexiones lentas se cierran para que reconecten y sincronicen desde la base de datos. Si se pierde `LISTEN`, los clientes reconectan; el historial persistente permite recuperar los avisos perdidos. Distintos procesos WebSocket reciben el mismo canal de PostgreSQL, cada uno para sus propias conexiones. No se necesita Redis para este esquema.

El chat ya usa ese mismo WebSocket para mensajes, escritura y lecturas. Sus envíos y los cambios de lectura se guardan mediante HTTP; luego se notifica el cambio. El latido ping/pong del servidor, cada 20 segundos, solo verifica la conexión y la sesión: no consulta las bandejas por navegador. Los reintentos de conexión usan espera creciente, hasta 30 segundos. Los intervalos de otras funciones, como verificar el estado de un formulario de identidad o del feed, son independientes de estas campanas.

Las campanas muestran cuándo están conectando o reconectando; la solicitud del ticket tiene un límite de ocho segundos. El formulario de identidad y la cola de solicitudes también reciben las señales de cambios para actualizar sus estados, conservando los campos y evidencias de los borradores en curso.

### Proxy de Clouding

Si Docker publica `3000 → 5000` y `3001 → 5001`, Nginx debe enviar `/` al puerto 5000 y **`/realtime` al puerto 5001**, con `proxy_http_version 1.1`, cabeceras `Upgrade` y `Connection "upgrade"` y conservación del origen. Un bloque `/socket.io/` no cubre `/realtime`. Antes de recargar, comprueba con `nginx -t`. Una petición HTTP ordinaria a `/realtime` puede devolver 404 vacío desde el servicio; una conexión WebSocket con ticket inválido debe devolver 401. Una página HTML 404 de Next.js indica que la ruta está llegando al frontend.

## Despliegue y pruebas

### Nombre de la plataforma en correos

La migración **035** añade `application_settings.platform_name`, con valor inicial **Clikiss**. Administración → Configuración → Nombre de la plataforma permite cambiarlo con los mismos permisos, revisión concurrente y auditoría que el resto de ajustes. El remitente visible, el prefijo del asunto y la firma de los correos de moderación, verificación, recuperación y prueba utilizan ese valor. `MAIL_FROM` conserva la dirección del buzón; su nombre visible antiguo, por ejemplo «Conecta», ya no sustituye la marca configurada.

La marca se consulta al enviar: los mensajes pendientes también usan el nombre vigente, sin reescribir el historial de notificaciones ni los motivos del equipo. Los correos ya entregados conservan su contenido original. Aplica la migración 035 y reinicia la aplicación y su procesador de correo al desplegar esta corrección. `npm run test:platform-brand` verifica el remitente MIME, el buzón, el asunto, la firma, cambios de nombre y permisos con un transporte local en memoria, sin enviar correos externos.

Aplica las migraciones hasta **035** con el procedimiento habitual de `db:migrate` y despliega la nueva versión. Reinicia también el proceso WebSocket: `npm run dev` / `npm start` ya lo incluyen. En producción el proxy debe permitir Upgrade en `/realtime`, como muestra `deploy/nginx.conf.example`; `NEXT_PUBLIC_REALTIME_URL` es opcional si se publica esa ruta en el mismo dominio. Las migraciones iniciales incorporan la identidad y el contenido ya pendientes, sin generar registros históricos masivos de cuentas. Los avisos se conservan mientras exista su cuenta de origen; no se establece una purga automática en esta versión.

Con los servicios locales en ejecución:

```sh
npm run test:admin:notifications
npm run test:notifications:realtime
```

Las pruebas usan cuentas temporales y verifican los eventos reales de base de datos, deduplicación, permisos, lectura independiente, paginación, marcado masivo frente a nuevos eventos, navegación y persistencia tras recargar. La prueba de WebSocket inicia un proceso aislado en un puerto temporal; comprueba entrega selectiva, revocación de roles, suspensión de sesión, lecturas entre pestañas, rollback, reconexión, ausencia de consultas periódicas de ambas campanas y los eventos del chat. No envían correos ni documentos a servicios externos.
