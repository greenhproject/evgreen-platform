# Arquitectura EVGreen

Aplicación existente: React 19, TypeScript, Vite, Tailwind, Wouter, tRPC/Express, Drizzle/MySQL, jsPDF y almacenamiento protegido. Se conservan dependencias, Dockerfile, repositorio, identidad, dominio y lógica comercial.

## Autorización ante operador de red

`shared/space-grid-authorization.ts` define los campos, validaciones y profesional autorizado del ejemplo. `server/spaces/feasibility/grid-authorization-service.ts` lee una postulación únicamente después de validar el token documental y genera un PDF sin persistencia ni firma. El generador local reutiliza los logos oficiales ya incorporados en cartas y pagina el texto sin depender de recursos externos. Dos mutations públicas POST permiten precargar datos y descargar; el cliente confirma los datos y luego firma fuera de la aplicación y carga el documento.

El nuevo tipo `AUTORIZACION_OPERADOR_RED` reutiliza almacenamiento cifrado, versionado, límites y revisión humana del portal. `requirements_version` preserva expedientes anteriores con valor 1; el alta de nuevas solicitudes declara explícitamente versión 2. La migración sólo añade un campo y un valor final al enum; no cambia filas comerciales, firmas ni estados. La plantilla de correo calcula los conteos usando la versión guardada.

La interfaz sigue el diseño oscuro/verde del portal existente, con formulario inline, una columna móvil y dos cuando hay espacio, controles de al menos 48px, mensajes claros y sin persistir datos del formulario en el navegador.

## Desarrollo seguro

La vista previa administrada usa Vite en puerto 3000, sin levantar los trabajos operativos de Express (facturación, reservas, OCPP ni registros de cron). Los endpoints se verifican con callers tRPC y dependencias externas sustituidas por dobles en memoria; el servidor productivo conserva su arranque. No se usa la base compartida para datos sintéticos.

## Error de postulación pública

`spaces.submit` incorpora un middleware limitado al procedimiento para interceptar errores internos/SQL después del handler, sin modificar las validaciones Zod ni los permisos. Reutiliza `shared/space-save-errors.ts` con acción `crear`; el cliente también filtra mensajes para compatibilidad con servidores anteriores. La referencia de soporte se registra con códigos técnicos permitidos, sin consultas, parámetros ni datos del formulario. La transacción existente de postulación/bitácora no cambia.

La comprobación SQL usa el caller real, Drizzle y un MySQL compatible efímero en localhost con sólo estructura de tablas, dobles de notificación/storage y limpieza garantizada. El DSN de esta prueba es distinto, exige host local y nombre de base `space_submit_isolated`; se omite sin esa variable. No se inicia Express ni se escriben fixtures en la base administrada.

## Reasignación de estaciones

`stations.ownership` es un subrouter independiente, protegido por el administrador estricto de `_core/trpc`; `stations.update` continúa sin admitir propietario. `ownership-service.ts` consulta sólo datos mínimos de los candidatos, valida actividad/roles y empresa, y registra el cambio atómicamente bajo lock de la estación. La migración 0074 añade únicamente `station_ownership_changes`; un ejecutor explícito verifica esquema/índice y no se ejecuta al arrancar el servidor.

Los eventos conservan una referencia idempotente, fecha UTC y el último ID de transacción de la estación. El corte por ID, serializado con los tres creadores de sesiones bajo el mismo lock, evita depender de la precisión de timestamps o del reloj del cargador. El resolver SQL de `ownership-attribution.ts` determina quién era propietario cuando se creó cada transacción, usando el primer evento cuyo corte la cubre o el propietario vigente si no hay evento posterior. Las consultas financieras usan ese alcance histórico separado del acceso operativo; crowdfunding mantiene su rama de participación. No se modifican importes ni registros de saldo/payout/share al transferir.

`StationOwnershipPanel` vive dentro del cuerpo del formulario existente, con búsqueda inline, resumen anterior→nuevo, motivo, aceptación revocable e historial. Confirmar la reasignación no guarda otros campos ni cierra el formulario; Guardar cambios no transfiere propiedad. No hay otro modal, cambios de sidebar ni desbordamiento deliberado. El preview sigue siendo Vite sin backend operacional; QA usa API en memoria y MariaDB efímero con estructuras sin filas comerciales.

## Origen operativo canónico

Una política compartida de navegación mantiene el destino fijo `https://app.evgreen.lat` y una lista exacta de hosts legados y familias de rutas operativas. El middleware HTTP sólo redirige GET/HEAD con un único X-Original-Host de la gateway, sin fallback a Host/Forwarded, y se registra antes del inicio OAuth y del fallback SPA. Las rutas públicas, callbacks en curso, POST y upgrades OCPP no cambian. El cliente añade una barrera de montaje para navegación SPA/PWA y para la raíz autenticada: no monta App ni sus banners/consultas operativas mientras sale hacia el dominio canónico. Nativo, Preview y staging quedan excluidos.

No hay proxy de API ni transferencia de cookies o tokens: el navegador autentica normalmente en el origen que controla el socket. La política conserva QR/conector y navegación, excluye credenciales de URL y nunca usa un parámetro de retorno como origen. La landing y documentos por token siguen servidos como antes. Los dos servidores conservan su configuración/servicios actuales; unificación de navegación no constituye un broker multi-instancia ni una alteración de la conexión física.

La redirección HTTP añade un fragmento vacío explícito para impedir que el navegador herede `#access_token` u otros secretos invisibles para el servidor. La navegación cliente conoce el fragmento y conserva sólo anclas no sensibles. El gate se coloca alrededor de App en main.tsx, no como un efecto dentro de una página ya montada; la raíz comercial consulta únicamente auth.me antes de elegir entre landing anónima y salida al origen operativo. No se cambian getBaseUrl/VITE_API_URL ni el mecanismo de cookies, Auth0 o claims nativos.
