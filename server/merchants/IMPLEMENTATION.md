# EVGreen Rewards: red de comercios aliados

Implementación del 4 de diciembre de 2026. Este módulo utiliza los puntos existentes de EVGreen; no crea una segunda moneda ni cambia sus parámetros comerciales.

## Dónde ingresar

- **Comercio aliado:** `/comercio`, también accesible desde el perfil del usuario. Cualquier cuenta autenticada puede comenzar su comercio como borrador.
- **Cliente:** `/rewards`, accesible desde el perfil y la tarjeta de fidelización.
- **Administración:** `/admin/merchants`, accesible desde la configuración de fidelización. No se agregó otra entrada al menú lateral.

Las membresías `OWNER`, `MANAGER`, `CASHIER` e `INTEGRATOR` pertenecen a cada comercio y no sustituyen el rol global de la cuenta. El servidor controla comercio, sucursal y permisos; ocultar una pestaña no es el único control.

## Alta del comercio

El asistente permite seleccionar tienda física, virtual o ambos canales. Sus seis pasos cubren canal, perfil y sucursales, primer beneficio, condiciones, equipo e integración/solicitud de activación. El perfil tiene autoguardado validado y un botón de guardado explícito. Es posible guardar el avance, salir y retomarlo.

Los beneficios pueden ser productos, descuentos o una combinación. Se configuran puntos, valor informativo en COP, compra mínima, stock —incluido cero o ilimitado—, límite por cliente y vigencia. Los valores monetarios son enteros COP; se aceptan entradas locales como `5.000,00` sin impedir borrar temporalmente una casilla.

El comercio se crea en `DRAFT`. Solicitar activación lo lleva a revisión, no a operación real automática. Administración puede activar, suspender o devolver a borrador con nota y confirmación explícita. Para los canales virtuales se exige evidencia válida de los cinco tests y del webhook antes de activar. La financiación EVGreen requiere aprobación separada; no se ejecutan transferencias bancarias.

## Canje en caja

1. El cliente genera un QR/código temporal en Rewards. Es aleatorio, vence en cinco minutos y no contiene su cédula ni su identificador interno.
2. La caja escanea el QR o escribe el código; selecciona beneficio, compra, sucursal y referencia del pedido. Escanear no descuenta puntos.
3. El cliente revisa comercio, pedido, puntos y beneficio en su aplicación y autoriza expresamente.
4. Los puntos quedan reservados; no pueden convertirse simultáneamente en saldo de billetera.
5. El comercio confirma la entrega. Sólo entonces se aplica el débito y queda el comprobante.

La solicitud pasa por `REQUESTED → RESERVED → APPLIED`. Cancelar o vencer libera la reserva. Un reverso autorizado exige motivo, restaura puntos una sola vez y respeta si el stock originalmente era finito o ilimitado. La referencia activa de pedido y las claves de idempotencia previenen duplicación; reutilizar una clave con otro contenido se rechaza.

## Tienda virtual y API

API canónica: `https://app.evgreen.lat/api/merchant-rewards/v1`.

El portal permite crear y revocar claves TEST/LIVE, configurar un webhook y ejecutar AUTH, REDEEM, CANCEL, DUPLICATE y WEBHOOK. Las claves se muestran sólo al crearlas y se almacenan como hash; los secretos del webhook se cifran. TEST usa un sandbox independiente, no el ledger ni los clientes comerciales. LIVE exige un comercio activo y permisos explícitos.

Documentación descargable desde Integración:

- `/api/merchant-rewards/v1/docs/quickstart.md`
- `/api/merchant-rewards/v1/docs/openapi.json`
- `/api/merchant-rewards/v1/docs/postman.json`

Las solicitudes modificadoras de la API usan `Idempotency-Key`. El backend de la tienda mantiene sus secretos fuera del navegador. La autorización del cliente real sigue siendo necesaria; la API no puede aprobar puntos de otro usuario. Los webhooks usan HMAC y ACK firmado verificable; un HTTP 200 genérico no marca la conexión como lista. Los cinco tests se ejecutan en servidor y su evidencia corresponde a la configuración vigente.

Esto es una API genérica funcional, no un plugin instalado en Shopify, WooCommerce u otro proveedor. La conexión con una tienda específica requiere su backend y su URL de webhook, no proporcionados en esta solicitud.

## Garantías técnicas

Motor Drizzle/MySQL con transacciones READ COMMITTED, bloqueo común de usuario compartido con fidelización, orden de locks estable, reintentos de deadlock contenidos, snapshots y hashes de contenido inmutables. Ledger, reservas, stock, comprobante, auditoría, obligaciones de financiación y outbox se confirman en la misma transacción. La conversión a billetera conserva el saldo disponible y una clave estable durante reintentos.

La API aplica JSON máximo 16 KiB antes del parser global. El webhook exige HTTPS, DNS público seguro con destino fijado, TLS verificado, sin redirecciones y límites de tiempo/tamaño. Las entregas tienen un outbox durable con leases y reintentos acotados.

Migración `drizzle/0072_merchant_rewards.sql`: 19 tablas nuevas, 18 índices secundarios explícitos y nueve restricciones únicas secundarias. Generada desde los dos esquemas aislados, revisada y aplicada al proyecto EVGreen verificado. No ALTER/DROP de tablas anteriores ni siembra de comercios, beneficios, canjes o claves.

## Automatización

El callback `/api/scheduled/merchant-rewards-jobs` autentica la identidad cron y busca su configuración por `taskUid`, nunca por datos del cuerpo. Procesa vencimientos y reintentos del outbox en lotes acotados. No se agregaron timers periódicos al servidor.

**Estado previo a publicación:** callback implementado y probado, pero el nuevo Heartbeat aún no registrado. Requiere publicar esta versión en Manus, verificar su API y registrar un único UID en `merchant_rewards_automation`. El despliegue Railway no sustituye esa publicación. Los accesos a los canjes y su confirmación validan caducidad aun sin cron, pero los reintentos desatendidos de webhooks requieren activar el Heartbeat.

## Validación y límites

QA navegador: **68 comprobaciones aprobadas** sobre componentes reales en 360, 390, 1024 y 1440 px, incluidos canje con autorización, rechazo de confirmación prematura, cámara sin dispositivo con alternativa manual, cinco botones API, revocación con confirmación, separación de roles, decisión administrativa, reintento de billetera con la misma clave, wizard de seis pasos y reanudación. Cero overflow horizontal, errores de página, solicitudes a backend real o fixtures comerciales. Arnés temporal retirado del proyecto y servidor visual aislado detenido.

Las pruebas del motor y la integración usan repositorios estrictos de memoria y contratos del adaptador; no se afirma una prueba de concurrencia sobre un servidor SQL aislado real. La suite global excluye explícitamente siete integraciones anteriores que requieren BD aislada y respeta otras guardias preexistentes. El resumen final de pruebas, TypeScript, build y publicación se registra al cerrar QA.

No se emitieron sesiones productivas ni se crearon comercios/canjes comerciales para las pruebas. No se enviaron comandos OCPP, cobros, pagos, mensajes a clientes ni ajustes de saldos. No se modificaron los módulos anteriores de factibilidad. La cámara física de un teléfono, una tienda externa específica y una nueva publicación de los bundles nativos Android/iOS no forman parte de esta validación web.

### Cierre de QA — 2026-12-04T04:12:40Z

Suite global segura: **296 archivos y 2.928 pruebas aprobadas**; cinco suites y siete pruebas omitidas por guardias anteriores; otras siete integraciones de BD excluidas explícitamente por no disponer de un entorno SQL aislado. Se corrigió un fallo real de inicialización temprana del nuevo repositorio mediante un proveedor lazy, sin alterar los mocks ni pruebas históricas. TypeScript final PASS y build de producción PASS. La evidencia del módulo incluye 26 pruebas core, 55 API/seguridad, 27 helpers UI, contrato compartido y callback/wiring/banner dentro de la suite global. Conteos verificados por SQL: 19 tablas nuevas, 27 índices secundarios, cero comercios, canjes, claves, filas sandbox y configuración cron. El campo `stock_debited` existe como boolean con default cero.

La publicación GitHub/Railway y la activación del Heartbeat se verifican posteriormente; este registro no afirma que ya hayan concluido.
