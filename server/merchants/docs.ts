import { MERCHANT_CANONICAL_API, merchantApiScopes } from "./integration-service";

export const merchantQuickstart = `# EVGreen Rewards: guía de integración para comercios

## 1. Qué integra esta API

Esta es una API REST genérica para el backend de una tienda, POS o comercio electrónico. No hay un conector instalado para Shopify o WooCommerce, ni se promete compatibilidad automática con sus plugins. Su equipo debe implementar las llamadas y un receptor de webhooks. Los canjes no acreditan dinero a la billetera: los puntos y la obligación comercial quedan registrados. Si un beneficio es financiado por EVGreen, requiere aprobación administrativa; no se realiza una transferencia bancaria automática.

Base pública: **${MERCHANT_CANONICAL_API}**. Health y los documentos son públicos; todos los demás endpoints requieren Bearer. No utilice el host de una petición entrante para construir la base.

## 2. Crear y aprobar el comercio

1. Inicie sesión en EVGreen y abra /comercio. Cree el borrador y complete datos, contacto, condiciones, sucursales si es físico y al menos un beneficio. Los roles del comercio no sustituyen el rol global de EVGreen.
2. OWNER o INTEGRATOR administran integración; MANAGER puede consultarla y CASHIER no tiene acceso a claves ni secretos. Agregue colaboradores que ya tengan cuenta; no se envía un email de invitación automáticamente.
3. En Integración, cree una clave TEST, guárdela en el servidor de su tienda y ejecute las pruebas. La clave completa aparece **una sola vez**. TEST funciona en borrador y usa únicamente el cliente ficticio DEMO, no usuarios ni puntos reales.
4. Para comercio virtual o mixto, guarde su URL HTTPS de webhook, copie el secreto mostrado y configure el receptor descrito abajo. Ejecute las cinco pruebas, incluida WEBHOOK. Para un comercio físico sin webhook, WEBHOOK no aplica y bastan las cuatro pruebas de flujo.
5. Solicite activación. Un administrador revisa y aprueba el comercio y la financiación explícita que corresponda. No se autoactiva al pasar las pruebas. Sólo entonces cree una clave LIVE.

La evidencia tiene vigencia de siete días y corresponde a las claves TEST y la URL/versión de webhook vigentes. Crear/revocar una clave TEST o guardar/rotar el webhook obliga a repetir las pruebas; una prueba antigua no prueba la configuración nueva. Provisionar LIVE tras aprobar no invalida TEST. Los estados guardado, autenticado y verificado no son equivalentes: guardar una URL no la verifica y un HTTP 200 genérico no es suficiente.

## 3. Claves y seguridad del servidor

Use Authorization: Bearer <TEST_KEY_OR_LIVE_KEY>. Las claves se guardan sólo como hash SHA-256 en EVGreen; en el portal sólo se listan prefijo y estado. Nunca exponga claves en JavaScript del navegador, aplicaciones móviles, URLs, analytics, git o registros. Guárdelas en el gestor de secretos del backend y redacte Authorization en su proxy.

Cada clave está limitada a un comercio y a los seis scopes explícitos: ${merchantApiScopes.join(", ")}. No tiene un permiso general ni acceso a otras APIs de EVGreen. TEST expira a los 30 días y LIVE a los 90; máximo 10 claves vigentes por comercio. Revocar impide nuevas peticiones inmediatamente; una operación que ya inició una transacción puede finalizar. Se aplican límites atómicos en BD de 120 peticiones por clave/minuto y 600 por comercio/minuto. Las pruebas tienen 10 segundos de cooldown y 20 por hora; los desafíos remotos, máximo tres por hora. Un 429 incluye Retry-After; respete la espera.

LIVE se valida en cada llamada: comercio ACTIVE y aprobación administrativa. Una suspensión bloquea LIVE. No se envían customerCode ni memberCode en webhooks. El orderReference debe ser un identificador **opaco**: no escriba emails, teléfonos, cédulas ni nombres en él.

## 4. Probar el flujo TEST completo

Importe /docs/postman.json o use estos ejemplos desde el backend. Todos los valores entre < > son marcadores, nunca secretos reales.

    GET /me
    Authorization: Bearer <TEST_KEY>

    GET /benefits

En TEST sólo existe el beneficio DEMO id 1: 100 puntos, valor COP 5000, compra mínima COP 10000, saldo ficticio inicial 1000 y stock 10. El sandbox está aislado por comercio y clave, dura 24 horas y se limpia de forma acotada. Máximo 100 canjes y 500 operaciones por sandbox. No use customerCode real en TEST.

    POST /redemptions
    Idempotency-Key: request-order-demo-001
    Content-Type: application/json
    {"benefitId":1,"customerCode":"DEMO","purchaseCop":10000,"orderReference":"DEMO-ORDER-001"}

Respuesta 201: guarde el id y estado REQUESTED. **Esto no descuenta puntos ni autoriza una compra.** Un intento de confirmar ahora devuelve 409.

    POST /sandbox/authorize
    Idempotency-Key: approve-order-demo-001
    {"id":"<REDEMPTION_UUID>","customerCode":"DEMO"}

Este endpoint sólo existe para TEST. Simula la decisión del cliente ficticio, persiste RESERVED y reserva puntos y stock. LIVE siempre lo rechaza: una clave comercial nunca puede aprobar por el cliente.

    POST /redemptions/<REDEMPTION_UUID>/confirm
    Idempotency-Key: confirm-order-demo-001
    {}

El estado pasa a APPLIED una vez. Consulte GET /redemptions/<REDEMPTION_UUID>. Para probar cancelación, cree otro pedido, autorícelo y use POST /redemptions/<ID>/cancel con {"reason":"Pedido cancelado por el cliente"} e Idempotency-Key propia: libera reserva y stock. También puede cancelar REQUESTED. Una cancelación de APPLIED es inválida: use /reverse con razón y clave nueva para restaurar puntos y stock una sola vez.

En el portal, AUTH verifica Bearer válido, clave inválida y revocación; REDEEM verifica los estados completos y rechazo sin autorización; CANCEL verifica cancelación persistida y rechazo posterior; DUPLICATE verifica repetición estable, rechazo de payload cambiado y pedido duplicado, además de rollback único. Cada ejecución utiliza credencial hash-only temporal, el mismo despachador REST y un sandbox persistido separado, luego elimina sólo sus simulaciones. Sólo se conserva el resumen, no se crean usuarios DEMO ni movimientos del ledger real.

## 5. Integración LIVE: el cliente tiene la última palabra

Obtenga el customerCode temporal desde /rewards en la app EVGreen del usuario. Es un código aleatorio de cinco minutos; no es una cédula ni un identificador de cargador. Puede escanear el QR o ingresar el código manualmente. No guarde ese código en logs.

Llame POST /redemptions con el benefitId elegible, customerCode, COP enteros, orderReference opaco e Idempotency-Key. Puede incluir branchId del comercio; el servidor valida la sucursal y los límites. La solicitud devuelve REQUESTED con snapshot inmutable del beneficio. El usuario autenticado debe ver y aprobar en EVGreen el comercio, el pedido, puntos y valor. Esa aprobación reserva puntos y stock y devuelve RESERVED. Su backend consulta el estado (GET) y sólo confirma cuando sea RESERVED y la reserva no haya expirado. No entregue un beneficio por REQUESTED ni por una respuesta HTTP de transporte sin revisar el estado.

Confirmar aplica el débito y recibo en una única transacción. Los estados terminales son APPLIED, CANCELLED, EXPIRED o REVERSED. REQUESTED y RESERVED vencen a los cinco minutos; las consultas y operaciones validan vencimiento aunque el cron esté detenido. Cancelar libera reservas sin debitar; una operación APPLIED requiere reversión, no cancelación. Revertir tiene auditoría, devuelve puntos/stock exactamente una vez y no ejecuta pagos bancarios.

## 6. Idempotencia y recuperación de errores

Toda mutación REST requiere Idempotency-Key entre 8 y 100 caracteres, distinta por operación lógica (solicitar, aprobar DEMO, confirmar, cancelar, revertir). Guarde la clave en su backend antes de enviar. Si hay timeout o 500, reintente la misma operación con la misma clave y el mismo cuerpo. El servidor conserva la respuesta; no se duplica el débito. Si reutiliza la clave con un payload diferente devuelve 409. Un pedido no puede tener dos canjes activos; puede iniciar un intento nuevo tras cancelación, vencimiento o reversión con clave nueva.

| HTTP | Acción sugerida |
| --- | --- |
| 400 INVALID_INPUT / INVALID_JSON | Corrija campos y tipos; COP y puntos son enteros. |
| 401 | Compruebe Bearer, entorno, revocación y expiración. |
| 403 | Revise scopes, comercio activo/aprobado o endpoint TEST exclusivo. |
| 404 | ID inexistente o no accesible en su comercio. |
| 409 | Estado incompatible, autorización pendiente, vencimiento, stock/puntos insuficientes o idempotencia cambiada. Consulte el estado; no fuerce el débito. |
| 412 PRECONDITION_FAILED | Condición previa incumplida, por ejemplo comercio inactivo o autorización pendiente; revise estado y aprobación. No trate esto como un fallo del servidor. |
| 413 | Cuerpo supera 16 KB. |
| 429 | Espere Retry-After y aplique backoff. |
| 500 / 503 | Reintente con la misma clave; nunca cree una segunda compra para compensar un timeout. |

Los errores siguen {"error":{"code":"CONFLICT","message":"..."}} y no incluyen SQL ni credenciales. Los DTO usan tiempos UTC en milisegundos; no confunda con el timestamp de firma en segundos.

## 7. Webhook HTTPS, firma y ACK de propiedad

Use una URL pública HTTPS de un dominio que controla (puerto 443), sin usuario/password ni fragmento. Guardar siempre rota el secreto y muestra el nuevo whsec_... una sola vez; no hay endpoint para leerlo otra vez. Actualice el receptor antes de ejecutar WEBHOOK. Vaciar la URL deshabilita webhook. El secreto se cifra con AES-256-GCM y una clave HKDF estable derivada del cookieSecret configurado por EVGreen; cambiar JWT_SECRET necesita una operación planificada de rotación de todos los webhooks. Nunca se almacena el secreto en texto plano.

Se bloquean todas las respuestas DNS privadas, loopback, link-local, multicast, IPv4 mapeadas en IPv6 y rangos de transición/documentación; una mezcla pública/privada se rechaza. El transporte fija la IP resuelta, conserva Host/SNI y verificación TLS, no sigue redirects, limita DNS y petición (8 segundos), y respuesta a 16 KB. No configure un endpoint local, una URL acortada que redirige ni un servicio que redirige a login.

Cada POST contiene JSON UTF-8 **congelado**, con id estable, type, merchantId, occurredAt, ackChallenge, orderReference/redemptionId y payload mínimo de puntos/valor/beneficio/estado. No incluye datos personales. Para el test, type es integration.challenge y payload.environment TEST. Los eventos reales son redemption.applied, redemption.cancelled y redemption.reversed.

Headers:

    X-EVGreen-Event-Id: <EVENT_UUID>
    X-EVGreen-Timestamp: <UNIX_SECONDS>
    X-EVGreen-Signature: v1=<HEX_HMAC_SHA256>

La firma es HMAC-SHA256(secreto, timestamp + "." + **bytes exactos del body**). Lea el cuerpo crudo antes de JSON.parse; no reconstruya JSON para verificarlo. Rechace timestamps con más de cinco minutos de diferencia y compare firmas en tiempo constante. El timestamp se renueva en cada retry; id, body, ackChallenge y secreto original del evento quedan estables.

Tras verificar firma y timestamp, deduplique por event.id. Procese/persista el evento, y responda HTTP 2xx con Content-Type application/json y exactamente estos campos:

    {"eventId":"<EVENT_UUID>","challenge":"<ACK_CHALLENGE_FROM_BODY>","signature":"<HEX_HMAC_SHA256_OF_ACK>"}

signature del ACK es **HMAC-SHA256(secreto, "ack." + event.id + "." + event.ackChallenge)**, sin prefijo v1=. Si ya procesó el id, devuelva el mismo ACK correcto. Un HTTP 200 vacío o {"ok":true} no pasa la prueba ni confirma entrega. El ACK firmado demuestra que el receptor configurado conoce el secreto y recibe el desafío; no certifica que su tienda haya implementado correctamente toda su lógica.

Ejemplo de receptor Node (secreto de gestor de secretos, nunca literal):

    const expected = createHmac("sha256", secret).update(timestamp + "." + rawBody).digest("hex");
    // Validar ventana temporal y timingSafeEqual con X-EVGreen-Signature sin "v1=".
    const event = JSON.parse(rawBody);
    // Persistir/deduplicar event.id y procesar el cambio.
    const signature = createHmac("sha256", secret).update("ack." + event.id + "." + event.ackChallenge).digest("hex");
    res.json({ eventId: event.id, challenge: event.ackChallenge, signature });

## 8. Entregas durables y operación

El núcleo encola en la misma transacción del canje: si el débito hace rollback, no se publica un evento. El outbox conserva body, destino y secreto cifrado originales, usa lease durable de 30 segundos y entrega al menos una vez. Rotar la configuración no altera eventos ya encolados; mantenga el secreto anterior disponible en su receptor hasta agotar la ventana de 24 horas. Sin ACK correcto se reintenta con backoff, máximo 10 intentos o 24 horas. Después queda DEAD para diagnóstico; no se redescuenta un canje ni se promete reenvío automático ilimitado.

El padre del despliegue debe configurar el Heartbeat administrado de EVGreen, publicar el callback /api/scheduled/merchant-rewards-jobs y guardar su UID antes de habilitar entregas periódicas. No hay setInterval ni worker vivo dentro del proceso web. Sin cron, las validaciones de vencimiento siguen protegiendo puntos, pero las entregas pendientes no avanzan automáticamente. Se limpian lotes limitados de sandbox/rate expirados, claves diagnósticas y auditoría antigua. Esta integración no crea ni modifica el cron por sí misma.

## 9. Checklist antes de producción

- Backend de tienda almacena claves/secretos fuera del navegador y redacta logs.
- Se probaron solicitud, autorización del cliente, confirmación, cancelación, rollback, vencimiento y repetición.
- Beneficio y financiación aprobados; comercio ACTIVE revisado administrativamente.
- Receptor devuelve ACK firmado, deduplica event.id y acepta retry con timestamp nuevo.
- Las cinco pruebas vigentes pasan para comercio virtual/mixto; el cron publicado está configurado.
- Se monitorean errores, claves próximas a vencer y entregas DEAD; no se promete un pago automático.

Documentos descargables: /docs/openapi.json, /docs/postman.json y /docs/quickstart.md.
`;

const errorSchema = { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" } } } } };
const redemptionSchema = { type: "object", required: ["id", "merchantId", "benefitId", "points", "status", "orderReference", "expiresAt", "createdAt"], properties: {
  id: { type: "string", format: "uuid" }, merchantId: { type: "integer" }, merchantName: { type: "string" }, benefitId: { type: "integer" }, benefitTitle: { type: "string" }, branchId: { type: ["integer", "null"] },
  points: { type: "integer" }, valueCop: { type: "integer" }, purchaseCop: { type: "integer" }, orderReference: { type: "string", maxLength: 100 },
  status: { type: "string", enum: ["REQUESTED", "RESERVED", "APPLIED", "CANCELLED", "EXPIRED", "REVERSED"] }, expiresAt: { type: "integer", description: "UTC milliseconds" }, createdAt: { type: "integer" }, appliedAt: { type: ["integer", "null"] }, reason: { type: ["string", "null"] }, environment: { type: "string", enum: ["TEST"] },
} };
const errorResponses = Object.fromEntries([400, 401, 403, 404, 409, 412, 429, 500, 503].map(status => [status, { description: `Error ${status}; ver quickstart`, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } }]));
const idParameter = { in: "path", name: "id", required: true, schema: { type: "string", format: "uuid" } };
const idemParameter = { in: "header", name: "Idempotency-Key", required: true, schema: { type: "string", minLength: 8, maxLength: 100 }, description: "Clave persistida por operación; retry con mismo payload" };
const reasonSchema = { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string", minLength: 3, maxLength: 300 } } };
const requestSchema = { type: "object", additionalProperties: false, required: ["benefitId", "customerCode", "purchaseCop", "orderReference"], properties: { benefitId: { type: "integer", minimum: 1 }, customerCode: { anyOf: [{ const: "DEMO" }, { type: "string", minLength: 5, maxLength: 100 }], description: "TEST exclusivamente DEMO; LIVE código temporal de usuario de 5+ caracteres" }, purchaseCop: { type: "integer", minimum: 0, maximum: 100000000 }, orderReference: { type: "string", minLength: 1, maxLength: 100 }, branchId: { type: ["integer", "null"], minimum: 1, default: null } } };
function operation(summary: string, scope: string, body?: object, parameters: object[] = [], created = false) {
  return { summary, description: `Scope ${scope}. TEST usa sandbox aislado; LIVE sólo comercio ACTIVE aprobado.`, security: [{ MerchantBearer: [] }], parameters, ...(body ? { requestBody: { required: true, content: { "application/json": { schema: body } } } } : {}), responses: { [created ? "201" : "200"]: { description: "Resultado; comprobar status", content: { "application/json": { schema: { $ref: "#/components/schemas/Redemption" } } } }, ...errorResponses } };
}
export const merchantOpenAPI = {
  openapi: "3.1.0", info: { title: "EVGreen Merchant Rewards", version: "1.0.0", description: "API REST genérica; no conectores Shopify/WooCommerce. Autorización del cliente sólo en app EVGreen. COP y puntos enteros." }, servers: [{ url: MERCHANT_CANONICAL_API }],
  components: { securitySchemes: { MerchantBearer: { type: "http", scheme: "bearer", bearerFormat: "evgr_TEST_<TOKEN> / evgr_LIVE_<TOKEN>" } }, schemas: { Error: errorSchema, Redemption: redemptionSchema, RequestRedemption: requestSchema } },
  paths: {
    "/health": { get: { summary: "Salud pública sin BD/PII", security: [], responses: { "200": { description: "Servicio disponible" } } } },
    "/me": { get: { ...operation("Comercio y entorno de la clave", "Bearer válido"), responses: { "200": { description: "merchant {id,name,status}, environment y scopes" }, ...errorResponses } } },
    "/benefits": { get: { ...operation("Beneficios elegibles del comercio", "benefits:read"), responses: { "200": { description: "Array de beneficios; TEST sólo beneficio DEMO id1" }, ...errorResponses } } },
    "/redemptions": { post: operation("Solicitar canje REQUESTED sin debitar", "redemptions:request", requestSchema, [idemParameter], true) },
    "/redemptions/{id}": { get: operation("Consultar estado y validar vencimiento", "redemptions:read", undefined, [idParameter]) },
    "/redemptions/{id}/confirm": { post: operation("Confirmar sólo RESERVED tras aprobación del cliente", "redemptions:confirm", { type: "object", additionalProperties: false }, [idParameter, idemParameter]) },
    "/redemptions/{id}/cancel": { post: operation("Cancelar REQUESTED/RESERVED y liberar reservas", "redemptions:cancel", reasonSchema, [idParameter, idemParameter]) },
    "/redemptions/{id}/reverse": { post: operation("Revertir APPLIED una sola vez", "redemptions:reverse", reasonSchema, [idParameter, idemParameter]) },
    "/sandbox/authorize": { post: operation("Sólo TEST: aprobar cliente ficticio DEMO", "redemptions:request", { type: "object", additionalProperties: false, required: ["id", "customerCode"], properties: { id: { type: "string", format: "uuid" }, customerCode: { const: "DEMO" } } }, [idemParameter]) },
    "/docs/openapi.json": { get: { summary: "Especificación pública", responses: { "200": { description: "OpenAPI JSON" } } } },
    "/docs/postman.json": { get: { summary: "Colección pública descargable", responses: { "200": { description: "Postman v2.1 JSON" } } } },
    "/docs/quickstart.md": { get: { summary: "Guía pública española", responses: { "200": { description: "Markdown", content: { "text/markdown": { schema: { type: "string" } } } } } } },
  },
};
const postmanRequest = (name: string, method: string, path: string, body?: object, authenticated = true) => ({ name, request: {
  method, header: [...(authenticated ? [{ key: "Authorization", value: "Bearer {{apiKey}}" }] : []), ...(method === "POST" ? [{ key: "Content-Type", value: "application/json" }, { key: "Idempotency-Key", value: `{{${name.startsWith("Solicitar") ? "requestKey" : name.startsWith("Aprobar") ? "approveKey" : name.startsWith("Confirmar") ? "confirmKey" : name.startsWith("Cancelar") ? "cancelKey" : "reverseKey"}}}` }] : [])],
  url: `{{baseUrl}}${path}`, ...(body ? { body: { mode: "raw", raw: JSON.stringify(body, null, 2), options: { raw: { language: "json" } } } } : {}),
  description: "Importar y reemplazar placeholders. No ejecutar LIVE sin autorización del cliente. Ver quickstart.",
} });
export const merchantPostman = {
  info: { name: "EVGreen Merchant Rewards — TEST primero", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json", description: "Ejemplos sin secretos. Capturar redemptionId de solicitud. Cambiar orderReference y claves para nuevo pedido; conservarlas para retry." },
  variable: [{ key: "baseUrl", value: MERCHANT_CANONICAL_API }, { key: "apiKey", value: "<TEST_KEY_FROM_BACKEND_SECRET_STORE>" }, { key: "redemptionId", value: "<REDEMPTION_UUID>" }, { key: "orderReference", value: "DEMO-ORDER-001" }, ...["request", "approve", "confirm", "cancel", "reverse"].map(k => ({ key: `${k}Key`, value: `${k}-DEMO-ORDER-001` }))],
  item: [postmanRequest("Health", "GET", "/health", undefined, false), postmanRequest("Mi comercio", "GET", "/me"), postmanRequest("Beneficios", "GET", "/benefits"), postmanRequest("Solicitar TEST", "POST", "/redemptions", { benefitId: 1, customerCode: "DEMO", purchaseCop: 10000, orderReference: "{{orderReference}}" }), postmanRequest("Aprobar DEMO (no LIVE)", "POST", "/sandbox/authorize", { id: "{{redemptionId}}", customerCode: "DEMO" }), postmanRequest("Consultar", "GET", "/redemptions/{{redemptionId}}"), postmanRequest("Confirmar", "POST", "/redemptions/{{redemptionId}}/confirm", {}), postmanRequest("Cancelar (otro pedido)", "POST", "/redemptions/{{redemptionId}}/cancel", { reason: "Cliente canceló pedido" }), postmanRequest("Revertir APPLIED", "POST", "/redemptions/{{redemptionId}}/reverse", { reason: "Devolución de pedido" })],
};
