# Factibilidad de espacios — integración

## Autorización ante el operador de red (2026-12-21)

Las solicitudes nuevas guardan `requirementsVersion=2`: cuatro documentos para persona natural y cinco para jurídica, incluido `AUTORIZACION_OPERADOR_RED`. Las anteriores permanecen en v1; no se reabren ni se cambia su correo congelado, sus firmas o sus documentos. Los reenvíos conservan la versión del expediente.

`getAuthorizationDraft({token})` y `downloadAuthorizationTemplate({token,applicantType,fields,confirmed:true})` son mutations POST con el token documental. Se precargan datos mínimos del firmante/espacio, editables, sin asumir que el postulante es propietario; el identificador del predio y NIT se completan sin inventarlos. La fecha actual de Colombia la fija el servidor. El PDF sigue las seis gestiones de la carta aportada, con el ingeniero y logos oficiales, firma en blanco y sin reutilizar la aceptación de la carta de intención. No guarda borrador, firma ni archivo: el cliente debe firmarlo y subirlo con el flujo cifrado existente, sujeto a revisión humana.

Migración aditiva `0073_space_grid_authorization.sql`; ejecutor idempotente `node scripts/migrate-space-grid-authorization.mjs --check|--apply`, sin ejecución en el arranque. Añade el tipo al final del enum conservando ordinales y `requirements_version` con default 1. Validado en MariaDB temporal con filas sintéticas y segunda aplicación sin cambios. Pruebas focales usan DB/storage/email en memoria; la verificación de navegador monta el portal real con tRPC en memoria y retira el arnés antes de guardar.

## Entradas

`router.ts` exporta `feasibilityRouter` para registrar como `spaceFeasibility`. Todas las operaciones públicas son **mutations POST**, incluido `getPortal({token})`, para que el token no aparezca en URLs tRPC. `getRequest({submissionId})` es query protegida admin/staff y retorna `FeasibilityPortalData | null`, sin enlace ni token. `resendInvitation({submissionId})` es mutation admin/staff y retorna `{success, portal}`; `portal` es string URL. Las descargas son mutations y retornan únicamente `{base64,fileName,mimeType}`. Las respuestas de portal y operaciones documentales son `FeasibilityPortalData` según el contrato compartido.

`service.ts` exporta las entradas de integración `ensureFeasibilityRequest(db, submission, signedAt?)`, `sendFeasibilityInvitation(submissionId)` y `processPendingFeasibilityInvitations()`.

`ensureFeasibilityRequest` se llama **solamente** dentro de la transacción de firma nueva tras el CAS, pasando el snapshot con `id`, `submitterEmail`, `spaceName`, `code`, `letterAcceptedAt` y opcional `city`/`spaceStatus`. Retorna `{requestId,token,url}`. Es idempotente por `submission_id`; no recorre ni encola firmas históricas. Tras el commit, await `sendFeasibilityInvitation`; el fallo de correo retorna `{success:false}` y no debe revertir la firma. El heartbeat durable del padre invoca `processPendingFeasibilityInvitations`, lote máximo 20 y concurrencia máxima 4. No se registra cron ni temporizador dentro de este módulo.

## Esquema

`drizzle/space-feasibility-schema.ts` exporta directamente `spaceFeasibilityRequests`, `spaceFeasibilityDocuments`, `spaceFeasibilityAutomation`, y los tipos `SpaceFeasibilityRequest`/`SpaceFeasibilityDocument`. Los consumidores internos importan este archivo directamente. La integración reexporta las tablas desde schema.ts. Migración aditiva aislada `drizzle/0071_space_feasibility_documents.sql`, generada y aplicada el 2026-11-30: sólo tres tablas nuevas y sus índices, sin cambios a registros comerciales.

Requests: `id`, `submissionId` unique, `tokenHash` unique, `tokenEncrypted`, `expiresAt`, `revokedAt`, `applicantType`, `status`, `privacyConsentAt`, `submittedAt`, `emailStatus`, `emailProviderId`, `emailSentAt`, `emailAttempts`, `emailGeneration`, `emailPayloadEncrypted`, `emailFirstAttemptAt`, `nextAttemptAt`, `sendingClaimAt`, `sendingClaimId`, `emailErrorCode`, `signedAt`, `createdAt`, `updatedAt`.

Documents: `id`, `requestId`, `documentType`, `version`, `isCurrent`, `storageKey`, `fileName`, `mimeType`, `fileSize`, `sha256`, `encryptionVersion`, `envelopeKeyVersion`, `reviewStatus`, `reviewNote`, `reviewedBy`, `reviewedAt`, `reviewHistory`, `privacyConsentAt`, `uploadedAt`. Unique `(requestId,documentType,version)`. Las reemplazos serializan sobre la solicitud y retienen todas las filas anteriores. Las revisiones repetidas anexan auditoría; no sobrescriben el historial anterior.

Automation: `id` PK (fila configurable 1), `scheduleCronTaskUid` nullable varchar65 con índice unique. El padre autentica el usuario cron contra ese UID; el módulo no registra ningún horario.

## Seguridad y operación

Token aleatorio 32 bytes, hash SHA256 para lookup, expiración 90 días, independiente del token de carta. El token y el payload fijo del outbox se cifran AES256GCM con HKDF en dominios separados usando `ENV.cookieSecret` (`JWT_SECRET`, mínimo 16 caracteres). No hay fallback inseguro. Solamente el reenvío administrativo explícito rota el token y la generación.

Los archivos se cifran siempre AES256GCM antes de `storagePut`, con IV nuevo de 12 bytes, tag de 16 bytes, AAD de solicitud/tipo/hash y HKDF separado. Si existe `SPACE_FEASIBILITY_ENCRYPTION_KEY`, se usa para documentos; el token/outbox siguen requiriendo JWT_SECRET. `envelopeKeyVersion` incluye un identificador derivado de la clave para detectar rotación. No se exponen keys ni URLs de almacenamiento. La descarga sólo obtiene la referencia del storageKey persistido, usa timeout y stream acotado, y verifica longitud/hash/tag/MIME. El helper compartido `storageGet` no acepta señal: se limita el tiempo de espera del módulo, aunque una llamada interna ya iniciada no se puede cancelar sin modificar ese helper.

Claves maestras deben mantenerse estables o realizarse una migración/re-cifrado controlado; no se implementa keyring para descifrar generaciones anteriores de claves maestras. No existe fallback a documentos en claro. Un fallo de transacción posterior a upload puede dejar un objeto cifrado sin referencia, pero nunca invalida la versión anterior ni publica el objeto; el helper existente no ofrece borrado.

PDF/JPEG/PNG únicamente, firmas de bytes y base64 canónico, límite 10MiB. Se rechazan PDFs con acciones activas/adjuntos conocidos. Esta validación no sustituye un antivirus o análisis semántico completo de todos los objetos PDF; la entrega es una descarga protegida, no una publicación HTML.

La invitación fija usa `SPACE_FEASIBILITY_EMAIL_FROM` o `EVGreen <notificaciones@evgreen.lat>`, según el dominio verificado informado por el padre, con replyTo y bcc administrativo. No duplica bcc si el destinatario ya es admin@greenhproject.com. URL base con HTTPS y whitelist de dominios EVGreen, priorizando PUBLIC_APP_URL/VITE_API_URL/APP_URL y fallback https://app.evgreen.lat; nunca req.host. El payload cifrado conserva destinatario, remitente, HTML/texto, link y headers idénticos entre intentos. Idempotency key `feasibility-invite-{requestId}` y sufijo `-g{emailGeneration}` sólo para reenvíos explícitos.

ENVIADO significa aceptación del proveedor, **no entrega**. Claim atómico con lease 5 minutos, máximo 5 intentos y ventana conservadora 23h50m desde el primer intento (dentro del límite 24h de idempotencia del proveedor). Al agotarse ventana o intentos se requiere reenvío administrativo explícito. Errores guardados sólo como códigos sanitizados, no mensajes del proveedor ni PII.

El outbox verifica el espacio tras reclamar el envío; si fue eliminado, revoca la solicitud, marca FALLIDO/SPACE_REMOVED y no contacta al proveedor. Todos los accesos públicos por token verifican la existencia del espacio; eliminar un espacio invalida el acceso público sin destruir la retención documental. Administradores pueden descargar versiones históricas por ID. Middleware protege mensajes de fallos internos no intencionales para no filtrar SQL/secretos.

## QA aislado

39 pruebas en `security.test.ts`, `service.test.ts`, `portal.test.ts`, con doble Drizzle en memoria en `test-memory-db.ts`, mocks de Resend/storage y sin red ni DB. Cubren doble ensure/claim concurrente, expiración/revocación, dominios separados y rotación de clave, MIME falso/tamaño/base64, descargas acotadas, roles y cruces de espacios, 3/4 requisitos, versiones concurrentes, historial de revisión, fallos/reintento estable/ID de proveedor, lease y ventana 24h, eliminación del espacio y errores sanitizados.

```bash
env -u DATABASE_URL -u TEST_DATABASE_URL -u BUILT_IN_FORGE_API_KEY -u OPENSOLAR_API_KEY \
  DOTENV_CONFIG_PATH=/dev/null pnpm exec vitest run \
  --config /home/ubuntu/evgreen-spaces-header-letter-qa/safe-suite.config.mjs \
  server/spaces/feasibility/*.test.ts
```

Los tests del módulo no envían correos ni usan SQL o storage reales. La integración validó S3 con un archivo sintético cifrado sin fila BD y Resend con su destinatario oficial de pruebas `delivered+...@resend.dev`, sin copia al administrador. Dos solicitudes con la misma clave devolvieron un solo ID y evento delivered. No se enviaron correos a clientes ni se crearon espacios/proyectos de prueba. La bitácora de integración y publicación está en `todo.md`.
