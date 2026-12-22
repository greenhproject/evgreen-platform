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
