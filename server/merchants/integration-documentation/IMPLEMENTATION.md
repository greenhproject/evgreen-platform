# Implementación merchant rewards integration

## Exports para el padre

`integration-router.ts` exporta `merchantIntegrationRouter`; registrar en appRouter como `merchantIntegration`. `api.ts` exporta `merchantRewardsApi` tanto named como default. Montar `app.use('/api/merchant-rewards/v1', merchantRewardsApi)` antes del parser global para conservar límite JSON de 16 KB. No hay autenticación genérica ni permisos wildcard.

`integration-events.ts` exporta `enqueueMerchantEvent(tx, event)`, `processMerchantIntegrationJobs({limit?, transport?, now?}={})`, `MerchantIntegrationTransaction`, `MerchantIntegrationEvent`, `IntegrationJobCounts` y `merchantRetryDelay`. Event whitelisted sin PII, frozen body/destino/secreto cifrado en el mismo tx del núcleo. Counts: `{claimed,delivered,retried,dead,cleaned}`. Sin loops temporizados ni worker residente; el padre monta `/api/scheduled/merchant-rewards-jobs`, autentica taskUid y configura Heartbeat tras publicar.

`integration-service.ts` exporta `getMerchantIntegrationReadiness(merchantId)` y overload `(tx,merchantId)`, además helpers de autorización/configuración. Readiness exige clave TEST vigente, pruebas de la configuración actual de menos de siete días, y webhook con ACK verificado para VIRTUAL/BOTH. PHYSICAL sin webhook admite cuatro pruebas. LIVE provisionado tras aprobación no invalida evidencia TEST. `merchantRewardsAutomation` mantiene UID único nullable; siete tablas integración estables, sin migraciones ejecutadas por este agente.

## Contrato tRPC

| Procedimiento | Input | Output |
| --- | --- | --- |
| getSettings query | `{merchantId}` | `{keys:[{id,name,environment,prefix,active,lastUsedAt,expiresAt}],webhookUrl,webhookConfigured,webhookVerified,tests,ready,apiBase}` |
| createKey mutation | `{merchantId,name,environment:'TEST'|'LIVE'}` | `{id,key,prefix}`; key visible sólo una vez |
| revokeKey mutation | `{merchantId,keyId:UUID}` | `{success:true}` |
| saveWebhook mutation | `{merchantId,url:HTTPS|''}` | `{success:true,secret?:string}`; guardado rota y muestra una vez |
| runTest mutation | `{merchantId,kind:'AUTH'|'REDEEM'|'CANCEL'|'DUPLICATE'|'WEBHOOK'}` | `IntegrationTestResult` compartido |

OWNER/INTEGRATOR gestionan; MANAGER sólo consulta; CASHIER no accede. Todas las llamadas usan merchant membership, sin elevar users.role. apiBase canónico `https://app.evgreen.lat/api/merchant-rewards/v1`.

## Núcleo real consumido

Se importan tipos `MerchantActor`/`MerchantScope` y exports reales `listMerchantBenefits`, `getMerchantRedemption`, `requestRedemption`, `confirmRedemption`, `cancelRedemption`, `reverseRedemption` de service.ts. Actor `kind:'service'`, UUID keyId, merchantId y scopes explícitos. Nunca actor user/admin ficticio. Cancel/reverse usan idempotencyKey opcional del núcleo para compatibilidad tRPC; REST siempre la exige. TEST no llama núcleo LIVE ni ledger existente.

## QA aislado

Dos suites: integration.test.ts (19) e integration-security.test.ts (36). Total 55. Adaptador Drizzle en memoria con rollback y serialización; todos los sockets HTTPS/DNS, base y core LIVE simulados. REST probado mediante Router.handle, sin abrir sockets. Comando seguro:

```sh
env -u DATABASE_URL -u TEST_DATABASE_URL DOTENV_CONFIG_PATH=/dev/null pnpm exec vitest run --config /home/ubuntu/evgreen-spaces-header-letter-qa/safe-suite.config.mjs server/merchants/integration.test.ts server/merchants/integration-security.test.ts
```

Cubren keys hash-only/revocación/expiry/tenant/scopes/adminapproval, rate concurrente, AUTH/REDEEM/CANCEL/DUPLICATE con evidencia de saldos/stock y cleanup, estados/payloadhash/retry/rollback/expiry separados TEST, HTTPS pinDNS/IPv4/IPv6 mapped/privados/redirect/ACK/signatures/cifrado AAD, outbox rollback/lease/concurrencia/retry/terminal y router/documents/HTTP412. No credenciales ni datos de producción usados.

## Operación y límites

No se probó ningún receptor real: WEBHOOK sólo se marca verificado en producción si su dominio público devuelve ACK firmado exacto; las pruebas unitarias simulan transporte. JWT_SECRET/cookieSecret debe tener 32+ caracteres; HKDF estable, AES256GCM con AAD merchantId. Rotar JWT_SECRET requiere rotación planificada de webhooks. Eventos previos conservan secreto y URL previos por 24 horas; receptor debe mantener secreto previo durante esa ventana.

Hay rate DB 120/key/min y600/merchant/min, máximo10 claves activas, TEST30d LIVE90d; diagnósticos20/h cooldownexacto10sec y webhook3/h; sandboxmáximo100canjes/500operaciones, TTL24h; requestDNS2sec/HTTPS8sec/respuesta16KB. Outbox máximo10 intentos/24h, lease30sec, cleanup200 filas por tabla. Falla desconocida nunca retorna SQL. Tabla readiness no guarda fixture de usuario ni ledger; sólo resumen vinculado al hash de configuración.

Documentos públicos sirven directamente los exports de docs.ts. Copias descargables quickstart.md/openapi.json/postman.json se regeneran con `integration-export-docs.ts` (no DB/network). No Shopify/WooCommerce connectors, transferencias bancarias ni pagos automáticos declarados.
