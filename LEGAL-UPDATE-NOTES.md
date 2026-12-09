# Actualización legal funcional — 9 de diciembre de 2026

## Documentos y alcance

- Términos y Condiciones: versión 2.0, `terms-2026-12-09-v2`. Se conservan las 27 secciones y las condiciones anteriores no afectadas por los cambios. La versión original de 23 de noviembre está archivada íntegramente y dispone de URL pública histórica.
- Aviso de Privacidad: `privacy-2026-12-09-v1`.
- Verificación de identidad y mayoría de edad: `verification-2026-12-09-v2`.
- Contenido, participación y moderación: `content-2026-12-09-v1`.
- Cookies y almacenamiento: `cookies-2026-12-09-v1`.

El responsable y domicilio se tomaron del documento aportado originalmente por el titular del proyecto: RIANDAMD, S.A.S. de C.V., Calzada del Hueso 722, Los Sauces, Coyoacán, Ciudad de México, C. P. 04940. El usuario designó expresamente `clikiss.contact@gmail.com` para privacidad, derechos ARCO, denuncias y retirada, también sin cuenta. No se enviaron mensajes a ese buzón ni se verificó su recepción mediante un envío.

## Correspondencia con el código

Los textos distinguen registro y declaración de edad de verificación documental; conservan el régimen de correo estampado por cuenta; describen Aventura como una preferencia voluntaria pendiente de aprobación; y recogen la moderación previa de archivos y textos, las participaciones individuales y la retirada de autorización.

La verificación es humana, con documento y video de 10 segundos, ambos giros y correcciones por sección. No se promete OCR, reconocimiento facial automatizado, consulta del emisor, prueba de vida certificada ni un proveedor externo de verificación. Los proveedores de infraestructura, correo, mapas y conectividad se describen de forma separada. No se inventan certificaciones, países de alojamiento concretos o acuerdos con proveedores.

Se explican cifrado y acceso restringido de evidencias, plazos operativos y borrado en segundo plano; límites de las copias de respaldo; registro de decisiones; mensajes almacenados sin promesa de cifrado de extremo a extremo; permisos y datos técnicos de llamadas y mapas; y medios manuales para ARCO y denuncias. La política de cookies se limita a sesión, preferencias y funciones externas existentes, sin afirmar que exista publicidad, analítica comercial o un gestor de consentimiento no implementado.

Se mantiene la prohibición de contenido explícito en funciones públicas. La plataforma actual no tiene un área de contenido explícito cuyo acceso de consumidores se controle por identidad verificada, ni un flujo de cobro: los textos no los anuncian como servicios disponibles. Las exenciones técnicas y los datos sintéticos de prueba se distinguen de la verificación humana; no se ocultan ni se presentan como identidad acreditada.

## Aceptación y trazabilidad

La migración **037** crea `legal_acceptances` para las versiones aceptadas y añade versión y fecha del consentimiento de identidad al expediente. No rellena aceptaciones retrospectivas ni modifica `adult_consents.policy_version`: las verificaciones y comprobaciones históricas de mayoría de edad siguen funcionando.

Al cargar una sesión, una cuenta sin aceptación de los Términos nuevos ve una confirmación específica de actualización. Su aceptación se registra una sola vez por usuario y versión. Los reintentos no duplican filas ni alteran la fecha anterior de declaración de edad. Los errores de consulta conservan la opción de reintentar y no se interpretan como falta de aceptación.

El endpoint de confirmación conserva compatibilidad con clientes anteriores que envían expresamente `adult=true`, `acceptTerms=true` y la versión de declaración de edad. Si se envía `termsVersion`, debe coincidir con la vigente; el cliente nuevo la envía. No se atribuye consentimiento por una visita o por un proceso de migración. El registro de `privacy_notice_version` identifica el aviso publicado asociado, no sustituye autorizaciones específicas para documentos o finalidades sensibles.

## Fuentes y revisión

Referencia normativa consultada el 9 de diciembre de 2026: [texto oficial de la Ley Federal de Protección de Datos Personales en Posesión de los Particulares](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf), mostrado por la Cámara de Diputados con reforma de 14 de noviembre de 2025. Se contrastaron los elementos del aviso, consentimiento, datos sensibles y el procedimiento ARCO; los plazos indicados corresponden al artículo 31. No se reprodujo extensamente el texto de la ley.

Esta entrega alinea documentos y flujos técnicos; no certifica cumplimiento jurídico, validez universal de consentimientos ni aprobación de un procesador de pagos. El operador debe sostener la atención del correo designado y los procedimientos de revisión, privacidad, eliminación y respuesta descritos. Corresponde contrastar la redacción final con asesoría jurídica y con las jurisdicciones y requisitos del proveedor que efectivamente le sean aplicables.

## Mantenimiento y comprobación

Las fuentes editables son `content/legal/*.md`. `npm run legal:build` genera `content/legal/documents.json` y el JSON de compatibilidad de Términos; `npm run build` también lo ejecuta automáticamente para no desplegar un JSON obsoleto. No cambies solo los JSON. El importador original de DOCX exige `--replace-current` antes de sustituir una versión activa. Para una actualización futura, conserva la versión anterior, incrementa su identificador en `shared/legal-versions.mjs` y revisa si exige nueva aceptación o autorización.

`npm run test:legal` comprueba las cinco URLs públicas, texto completo, hashes, enlaces, ausencia de requisito de sesión, visualización móvil/escritorio y sin JavaScript, y el archivo histórico. `npm run test:adult-consent` comprueba persistencia, errores recuperables y actualización de usuarios con declaración antigua sin duplicar ni perder los registros previos.

Aplicar migraciones **036 y 037** y desplegar la nueva compilación. Los cambios permanecen locales hasta el próximo commit/push y despliegue autorizado; las páginas no han sido publicadas automáticamente en el servidor.
