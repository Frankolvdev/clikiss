# Verificación humana de identidad — CliKiss

## Flujo de la persona usuaria

1. **Registro básico:** checkbox de 18 años y términos. La primera entrada autenticada presenta el modal de confirmación; no se solicita identificación para registrarse o conversar. Se conserva la configuración de validación del correo.
2. **Antes de publicar:** Mi perfil → Verifica tu identidad → Comenzar verificación. Tras autorizar la revisión privada, se abre una sesión de 24 horas. El usuario ve una sola tarea por pantalla, con progreso y botón Atrás.
3. **Captura guiada:** datos legales, tipo de documento y vencimiento (o declaración expresa de que no vence) → frente → reverso (se omite en pasaporte) → video del rostro → resumen y confirmación. Fotos JPG, PNG o WebP, hasta 6 MB cada una, de al menos 320 píxeles por lado. El protocolo nuevo `guided-video-v2` graba **10 segundos reales**, medidos desde el inicio de MediaRecorder con `performance.now()`: frente (0–2 s), derecha (2–5 s), izquierda (5–8 s) y centro (8–10 s). La interfaz muestra flechas, texto, cuenta restante y progreso; si se oculta la pestaña o la captura termina antes, el video se descarta. No se necesita papel, códigos ni micrófono. Se puede adjuntar un WebM o MP4 de 10 a 12 segundos y hasta 8 MB siguiendo ambos giros. El servidor decodifica y comprueba la duración, con tolerancia mínima de 9,5 s por diferencias de codificación. La cámara requiere HTTPS o localhost.
4. **Envío privado:** se envía todo al confirmar el resumen; no se suben archivos en cada paso. Antes del envío, las selecciones se conservan solo en memoria y se pierden al recargar o cerrar. Se eliminan metadatos de imágenes y audio/metadatos del video al normalizarlos. Enviar no aprueba la cuenta: queda pendiente y aquí aparecen resultado e indicaciones. Una sesión vencida requiere iniciar otra. No se permite usar la misma imagen en ambos lados del documento.
5. **Decisión humana:** el equipo aprueba, solicita correcciones por sección o rechaza desde Administración → Verificación de identidad. El usuario puede consultar el resultado en Mi perfil. Si se aprueba, puede enviar contenido, que pasa por una revisión adicional.

### Correcciones por sección (migración 036)

Al solicitar una corrección, el revisor marca **Tus datos**, **Frente**, **Reverso** o **Video del rostro**, y mantiene la explicación obligatoria. El usuario ve el motivo y las partes solicitadas; «Corregir lo solicitado» abre solo esos pasos. Por ejemplo, si se pide el reverso, no se vuelve a pedir el nombre, el frente ni el video. Los avisos en la campana y el correo indican qué se debe corregir.

La corrección reutiliza el expediente y el contexto de cifrado original, incrementando la revisión. Los archivos conservados permanecen privados y las sustituciones se confirman en una transacción; se eliminan físicamente las versiones reemplazadas mediante la cola existente. La API rechaza archivos de partes no solicitadas, revisiones antiguas, expedientes ajenos y evidencias faltantes. Una solicitud purgada no permite reutilizar sus documentos: exige una captura nueva completa. No se puede cambiar el tipo de documento en una corrección parcial; para hacerlo se retira y se inicia una solicitud nueva.

Solo en borradores de corrección, el titular recibe sus datos anteriores para completar lo solicitado. No se exponen esos datos en el estado general de una solicitud pendiente. Si se conserva un video antiguo, se conserva también su protocolo de revisión; si se reemplaza el video, se exige el protocolo de 10 segundos y ambos giros.

El video guiado es una evidencia para revisión humana; **no es una prueba de vida certificada ni una validación automática del documento contra su emisor**. No se garantiza detectar grabaciones previas, cámaras virtuales o deepfakes. Si el equipo no puede confirmar autenticidad, identidad, edad o vigencia, debe pedir evidencias nuevas o rechazar, nunca marcar comprobaciones por defecto. Antes de operar, prepara al equipo para reconocer documentos, alteraciones, discrepancias, suplantaciones y límites de la revisión remota.

## Qué comprueba el equipo

- Documento completo, legible, con nombre, foto y fecha de nacimiento comprobables.
- Tipo de documento, vigencia y ausencia de indicios de alteración o suplantación.
- Correspondencia del rostro del video con el documento.
- Reproducción del video completo: rostro visible, ambos giros y regreso al centro para el protocolo nuevo, sin indicios de edición, reproducción o suplantación. Los expedientes históricos conservan su instrucción original, incluida la revisión de papel cuando corresponda.
- Fecha de nacimiento leída del documento y 18 años cumplidos como mínimo. El revisor compara con la fecha declarada y lo confirma mediante un check. Una diferencia requiere corrección; el servidor no permite aprobar a una persona menor de edad.
- Vencimiento del documento. El usuario lo declara en sus datos y el revisor confirma con un check que coincide con el documento y no ha expirado, o que realmente no tiene vencimiento. No se inventa una vigencia a partir del check. Las solicitudes antiguas sin vencimiento declarado deben corregir **Tus datos** antes de aprobarse desde el panel nuevo.

La pantalla permite abrir cada foto a tamaño completo y reproducir el video privado. La aprobación exige las seis comprobaciones, sin exigir un motivo para aprobar, sin volver a escribir las fechas en el backoffice. El servidor valida los datos declarados; su validez máxima es un año desde la revisión, limitada por el vencimiento real confirmado. No se permite autoaprobar la propia identidad; hace falta otra persona autorizada del equipo.

Los administradores y moderadores con correo confirmado pueden revisar. Se conserva la configuración existente de segundo factor del backoffice. Soporte y usuarios comunes no pueden abrir las evidencias, ni siquiera conociendo la URL. Toda consulta de datos o fotos y toda decisión quedan en auditoría. Las explicaciones deben ser útiles para la persona sin incluir números de documentos ni información sensible innecesaria.

El acceso al backoffice comprueba primero la pertenencia al equipo y después la confirmación del correo. Una cuenta sin rol del equipo vuelve al sitio principal, aunque su correo esté sin confirmar, sin mostrar indicaciones propias del backoffice. La API conserva la denegación de acceso. Solo un miembro real del equipo puede recibir la indicación de confirmar su correo; los permisos se consultan en la base de datos y se pierde el acceso al retirar el rol. `npm run test:admin:access` comprueba estos casos y la ausencia de pantallas de administración durante la redirección.

## Publicaciones y participantes adicionales

Fotos, videos, historias, avatar, portada, foto de tarjetas, comentarios y reseñas requieren identidad y mayoría de edad verificadas. Las publicaciones permanecen privadas hasta aprobarse en Revisión de archivos o Revisión de textos. Las historias nuevas tienen 24 horas desde su primera aprobación.

Si aparecen otras personas, el autor declara los correos de sus cuentas de CliKiss. Cada participante completa su **propia verificación humana** y acepta el archivo concreto en Mi perfil → Participaciones. El autor no puede verificar ni consentir en nombre de otra persona. No se envían correos de invitación automáticos; debe avisar a sus participantes que consulten esa sección.

El moderador abre las referencias privadas de identidad del autor y de cada participante desde la revisión del contenido. Revisa el archivo íntegro, portadas, clips y textos, comparándolo con las evidencias y consentimientos. Las referencias de identidad se rellenan para facilitar el trabajo, pero la revisión y la confirmación son obligatorias. No se permite moderar contenido propio ni contenido en el que el moderador participa.

No se publica si falta una identidad vigente, una persona declarada, un consentimiento o una aprobación. Rechazar o retirar un consentimiento, revocar o retirar una identidad o vencer la vigencia oculta el archivo. Cambiar participantes invalida la aprobación anterior y solicita nuevos consentimientos. Borrar una cuenta participante no elimina silenciosamente ese requisito.

Las publicaciones pendientes, rechazadas o en pausa solo aparecen en el perfil de su autor, con su estado y una vista previa privada en color. El autor puede consultar sus propios archivos aunque todavía no tenga verificación vigente. Las personas participantes verificadas conservan su vista privada para consentir; esto no los incorpora al feed ni a perfiles públicos. Al quedar publicable, el archivo usa su vista normal y desaparece la etiqueta de moderación. Los perfiles y el feed actualizan periódicamente sus datos para reflejar decisiones recientes. Las historias demoradas empiezan su periodo visible de 24 horas al aprobarse, no al subirse. `npm run test:publication:visibility` comprueba estas reglas con fotos sintéticas, sin cambiar contenido real.

Antes de abrir una nueva publicación o historia se consulta si la cuenta puede publicar. Si todavía no puede, aparece un modal con **Ir a verificar** y **En otro momento**. Solo la primera opción lleva a Mi perfil → Verifica tu identidad; cancelar o pulsar Escape mantiene el contexto y restaura el foco. No se suben archivos mientras aparece el aviso. Las verificaciones pendientes muestran un mensaje de revisión en curso. Las cuentas habilitadas, incluido el seed y los superadministradores exentos, continúan sin ese aviso. El control se repite antes del envío y para comentarios o reseñas nuevos; el servidor conserva sus comprobaciones independientes. `npm run test:publication:access` valida las opciones del aviso y la navegación en móvil y escritorio.

Los videos requieren revisión humana completa, no solo la portada o algunas muestras. No hay reconocimiento facial automático de cada publicación ni análisis que garantice detectar todas las personas de un video. No se utiliza un proveedor externo de identidad. El antiguo webhook de Didit devuelve 410 y no puede aprobar ninguna cuenta.

## Configuración local y de producción

Ya se generó la clave local en `.env.local` sin mostrar su valor. No se necesitan cuentas, créditos ni claves de Didit.

Para producción se necesita **una clave privada propia de cifrado**, generada una sola vez antes de recibir documentos. Desde el directorio del proyecto en el host que contiene `.env.production`:

```bash
npm run identity:key -- --env=.env.production
```

El comando guarda `IDENTITY_ENCRYPTION_KEY` en ese archivo y no imprime el secreto. Si ya existe una clave válida, la conserva. No uses el prefijo `NEXT_PUBLIC_`. No generes una clave nueva dentro de un contenedor temporal o sin persistirla en las variables reales de producción. Si el host solo dispone de Docker, prepara el archivo de entorno persistente del host antes de arrancar el servicio.

**Conserva un respaldo protegido de la clave. Perderla impide leer las evidencias. No la reemplaces mientras existan documentos cifrados.** Una migración de almacenamiento entre servidores debe conservar también la clave correspondiente; no basta con copiar PostgreSQL y los archivos.

Las imágenes y el nombre/fecha declarados se cifran con AES-256-GCM, con un contexto ligado a usuario, solicitud y tipo de evidencia. Los objetos tienen identificadores aleatorios y no se insertan en `media_assets`; no son publicaciones ni URLs públicas. El almacenamiento privado existente puede ser local o S3. El acceso exige autorización en el servidor y las respuestas no se almacenan en caché. El navegador del usuario solo conserva sus selecciones durante el envío; el estado posterior no devuelve sus documentos ni datos legales.

Aplica todas las migraciones pendientes hasta **024_identity_guided_video.sql** y recrea los servicios con la nueva imagen y la clave de producción. No edites migraciones ya aplicadas. La 023 exige un expediente humano aprobado para autorizar publicaciones; la 024 distingue imágenes y video en el archivo privado y conserva las evidencias anteriores. Las verificaciones antiguas de otro proveedor no sustituyen este expediente. La normalización del video utiliza FFmpeg, ya incluido en el proyecto (`FFMPEG_PATH` si el entorno usa su propio binario).

Haz respaldo antes de desplegar. Conserva el proyecto y archivo Compose de tu servidor; no recrees volúmenes. El Compose del repositorio `deploy/compose.production.yaml` carga `.env.production`. `npm run dev` / `npm start` incluyen el proceso de retención de identidades junto con los procesos existentes.

## Datos del seed

Las migraciones 025 y 026 reparan las cuentas y publicaciones de prueba existentes. Los generadores de catálogo y carpetas también crean sus archivos aprobados. Se registran con proveedor `seed`, entorno `sandbox` y una referencia de prueba; no se fabrican documentos, consentimientos personales ni aprobaciones humanas.

La excepción requiere pertenecer a `test_accounts`, perfil `synthetic`, correo `@example.test`, lote activo y fecha de nacimiento adulta. Marcar un perfil como sintético por sí solo no basta. Las cuentas reales conservan todos los controles. Las cargas posteriores realizadas desde una cuenta de prueba quedan pendientes de moderación; solo los IDs enviados explícitamente por el generador se aprueban automáticamente. El backoffice distingue las cuentas del seed y explica los requisitos que bloquean aprobar otros archivos.

Para desplegar esta corrección, aplica las migraciones pendientes hasta **026_existing_seed_content.sql** con `npm run db:migrate`.

La migración **027_test_deletion_progress.sql** añade el seguimiento de las eliminaciones y la señal de actividad del proceso de fondo. El backoffice muestra cuentas restantes, progreso y errores. Una solicitud de borrado procesa un primer bloque; si el proceso de fondo no está disponible, el panel continúa por bloques mientras permanece abierto. Al recargar se conserva el avance en PostgreSQL. La biblioteca de originales queda cerrada y separada de las cuentas registradas. Las acciones y cargas del panel muestran indicadores; las listas usan tablas filtrables y ordenables (los filtros locales se identifican como de la página actual), y las búsquedas de publicaciones, reportes y auditoría consultan el servidor.

La migración **030_seed_import_invariants.sql** garantiza la aprobación del seed mediante disparadores al insertar `test_accounts` y al registrar sus archivos en `test_import_assets`, incluso si sigue ejecutándose un importador anterior. También repara los registros ya importados. Solo trata cuentas adultas ficticias de un lote activo y archivos con procedencia del generador; una subida normal posterior no se aprueba automáticamente. No crea expedientes humanos ni documentos falsos. En Administración → Verificación de identidad → **Cuentas de prueba (seed)** se muestra su estado en una lista de consulta separada, con paginación. Para desplegar esta corrección se deben aplicar las migraciones hasta **030**.

Despliega las migraciones hasta **027** y reinicia la aplicación para cargar el proceso de fondo actualizado. Con el servidor local activo, `npm run test:admin:experience` prueba una eliminación temporal de 25 cuentas, progreso 20/25, recarga, tablas, carga visible, diseño móvil y conservación de las cuentas reales.

## Superadministradores y avisos de moderación

La migración **028_superadministrator.sql** crea el rol `superadmin` y asigna, por indicación expresa del propietario, las cuentas `clikiss@gmail.com` y `frank.olv.dev@gmail.com`. Solo estas cuentas y las que posteriormente designe un superadministrador tienen exención de verificación de identidad para publicar. Los administradores normales conservan el requisito. La exención se identifica como `staff-exempt`, sin documentos ni afirmación de edad verificada; se pierde al retirar el rol, suspender la cuenta o retirar la confirmación de su correo. Los administradores normales no pueden modificar superadministradores ni asignar ese rol.

La moderación de contenido sigue aplicándose. Un superadministrador puede aprobar su propio archivo; un administrador normal puede rechazar o eliminar el suyo, pero otra persona debe aprobarlo. Los archivos anteriores sin declaración de participantes requieren confirmar expresamente que solo aparece el titular exento. Las demás personas siguen necesitando verificación y consentimiento individual.

**Rechazar** conserva el archivo privado con su motivo. **Rechazar y eliminar** elimina las publicaciones relacionadas, las referencias en avatar/portada/foto de tarjeta y el archivo con sus versiones. Las eliminaciones físicas fallidas quedan en una cola persistente; el procesador de video también retira sus salidas si el archivo se eliminó mientras se procesaba. No se aprueba ni se rechaza automáticamente el contenido antiguo.

La migración **029_moderation_notifications.sql** añade avisos persistentes y la cola de correo. Aprobar, rechazar o eliminar archivos, moderar textos y decidir verificaciones crea el aviso y el correo en la misma transacción que la decisión. La campanita conserva los mensajes y añade los avisos de la cuenta, con el resultado y estado de lectura; las correcciones y rechazos incluyen su motivo. Se actualiza al abrirse, al recuperar el foco y periódicamente. Solo el titular puede consultar o marcar sus avisos.

`scripts/moderation-notification-worker.mjs`, incluido en `npm run dev` / `npm start`, envía los correos usando la configuración SMTP existente, reintenta fallos hasta ocho veces y elimina los archivos pendientes. El historial distingue `pending`, `processing`, `sent`, `skipped` y `failed`. Las cuentas sintéticas y correos no confirmados conservan el aviso dentro de la app, pero no reciben correo externo. Un fallo del correo no revierte la moderación. Los reintentos usan una referencia de mensaje estable; SMTP no garantiza entrega exactamente una vez si el proceso se interrumpe tras enviar.

Para desplegar, aplica las migraciones hasta **029** y reinicia la aplicación para arrancar el nuevo procesador. `npm run test:moderation:notifications` prueba la exención, rechazo propio, borrado, campanita, privacidad, correo y reintentos con imágenes sintéticas y Mailpit local. No envía correos a las cuentas reales designadas.

## Conservación y eliminación

- Borradores sin enviar: un día.
- Solicitudes pendientes, rechazadas o con corrección: hasta 30 días desde el envío o decisión correspondiente.
- Aprobadas: hasta su vencimiento (máximo un año) y 30 días adicionales para evidencias históricas.
- Retirada por el titular: se revoca la autorización y las evidencias salen inmediatamente del archivo de revisión; la eliminación física se procesa en segundo plano.
- Eliminación de la cuenta: sus expedientes se eliminan y sus objetos cifrados entran en la cola de eliminación.

`scripts/identity-retention-worker.mjs` procesa vencimientos y eliminaciones pendientes cada minuto. El proceso solo trata objetos marcados como evidencias de identidad. Un expediente sin evidencias vigentes no autoriza publicaciones. Las decisiones y accesos mantienen una auditoría mínima sin copiar fotos, nombres legales, fechas de nacimiento o números de documento a los detalles del registro. Las copias de respaldo requieren un ciclo de conservación y acceso coherente con estas medidas.

Las políticas públicas actualizadas se describen en `LEGAL-UPDATE-NOTES.md`: Términos, Privacidad, Verificación, Contenido y Cookies, con contacto `clikiss.contact@gmail.com`. La versión original de Términos se conserva en el archivo histórico. La migración 037 registra nuevas aceptaciones y versiones de consentimiento de identidad sin reescribir declaraciones de edad anteriores. Confirma con el proveedor de pagos qué procedimiento y evidencias acepta: el código no certifica documentos ni garantiza esa aprobación.

## Pruebas

### Disponibilidad en Aventura

Desde la migración **038**, el registro presenta seis gemas y guarda la elección en `user.gemOnRegistration`. Al crear el perfil se copia a `profiles.gem`. Ojo de tigre mantiene `profiles.adventure_available` como intención de Aventura; un trigger sincroniza escrituras nuevas, clientes antiguos y seeds. La selección también viaja en el estado de OAuth para cuentas nuevas; iniciar sesión con una cuenta existente no cambia su preferencia. Las cuentas anteriores que solicitaron Aventura conservan Ojo de tigre; a las demás no se les asigna una intención arbitraria.

La función `adventure_is_available(user_id)` calcula la disponibilidad real: el perfil debe estar publicado, no suspendido, haber solicitado Aventura y cumplir `identity_can_publish`. Esto conserva las exenciones explícitas de superadministración y las verificaciones de los fixtures de prueba. Para las cuentas normales exige identidad y mayoría de edad aprobadas y vigentes, además del consentimiento de adulto existente.

Elegir Ojo de tigre antes de verificarse guarda una preferencia pendiente, sin autorizar la disponibilidad pública ni nuevos chats directos. Al aprobar la identidad se habilita automáticamente. Elegir otra gema desactiva Aventura. La tarjeta «Mi gema actual» al principio de Mi perfil guarda de inmediato, muestra progreso, permite reintentar y ofrece «Ir a verificar». Se actualiza por eventos de notificación/reconexión del WebSocket y al recuperar el foco, sin intervalo de consulta. Guardar los datos básicos del perfil no sobrescribe esta preferencia.

La misma función protege los perfiles públicos, Aventura por ubicación, el inicio de conversaciones directas y las invitaciones de reseña. Una verificación vencida, revocada o retirada quita inmediatamente la disponibilidad en el servidor, conservando la intención para una nueva aprobación. Las conversaciones ya existentes se conservan; la regla no elimina historial ni cambia el acceso por match.

`npm run test:gems` valida la migración en un esquema temporal y ejecuta `test:adventure` con su propio servidor y receptor SMTP local. Prueba el registro con gemas, aprobación humana, activación selectiva, cambios posteriores, vencimiento, revocación, filtros, chat, preparación de pagos y escritorio/móvil. Utiliza únicamente datos sintéticos y no modifica el servidor de desarrollo abierto. Deben estar aplicadas las migraciones y disponible PostgreSQL local.

- `npm test`: modelos, chat y almacenamiento.
- `npm run test:identity`: edad, vigencia, cifrado, aislamiento, participantes y conservación.
- Con `npm run dev:qa`: `npm run test:identity:manual` recorre envío humano, permisos de evidencias, corrección, checklist, rechazo de fechas inválidas, aprobación y revocación.
- Con `npm run dev:qa`: `npm run test:identity:browser` comprueba publicación, consentimiento individual, moderación, retirada, video e historias.
- Con `npm run dev:qa`: `npm run test:postgres` comprueba registro, sesión, chat y funciones sociales con identidades sintéticas solo para fixtures locales.

Las pruebas usan cuentas e imágenes sintéticas. No se enviaron documentos reales a terceros ni se contrataron servicios externos.

### Actualización privada de publicaciones (migraciones 054 y 055)

El centro de publicaciones se actualiza mediante WebSocket al cambiar el procesamiento, la declaración, el consentimiento, la identidad o los permisos de las personas involucradas. Cada evento invalida únicamente las listas de sus destinatarios; no transporta documentos ni contenido del archivo. Los cambios cancelados por PostgreSQL no se entregan.

La pantalla conserva la actualización manual, al volver a la pestaña y al reconectar. Cuando una identidad llega a su vencimiento, realiza una actualización puntual; no consulta el servidor cada diez segundos.

Para comprobar un video de prueba sin consumir trabajos de otras cuentas, `node scripts/media-worker.mjs --asset UUID` procesa únicamente ese archivo y termina. El arranque habitual sin argumentos conserva el procesamiento continuo de la cola.
