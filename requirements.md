# Requisitos EVGreen — espacios y documentación

La plataforma existente de gestión de electrolineras conserva su arquitectura, permisos, datos comerciales y diseño. Esta especificación documenta el cambio acotado de autorización ante el operador de red; los requisitos anteriores siguen en el código y en `todo.md`.

## Carta de intención

Conservar sin cambios la carta vigente 2026-12-17.1, la firma explícita, el cargo único de $1.000.000 COP sólo por desistimiento después de firma e inicio documentado de estudios o trámites, y la exclusión por envío o sola firma. No activar cobros automáticos ni cambiar cartas o PDFs históricos.

## Documentación tras la firma

Las nuevas solicitudes documentales incorporan, además de identidad, certificado del predio y recibo de energía, la autorización firmada para trámites ante el operador de red. Son cuatro documentos para persona natural y cinco para jurídica. El correo y el portal muestran la misma lista; descargar el formato no satisface el requisito: se requiere cargar el documento firmado y revisión humana. No se afirma que una validación de archivo compruebe la firma ni que el operador aceptará el formato.

El formato se basa en el DOCX aportado por el usuario: autoriza al ingeniero William Javier Lemus Vargas, C.C. 1.105.425.940, matrícula CN205-133463, de Green House Project S.A.S. (NIT 901.447.678-0), línea EVGreen, con las seis gestiones del ejemplo. No se añaden facultades ajenas. Precargar nombre/documento desde la carta firmada, empresa y ubicación desde el espacio, dejando claro que deben corresponder al propietario o representante legal. Permitir corregir esos datos y completar NIT e identificación real del predio sin inventarlos. Operador de red inicialmente ENEL COLOMBIA S.A. E.S.P., editable para otros operadores. Fecha actual generada por el servidor al descargar, con calendario de Colombia; no se arrastra la fecha del ejemplo ni la fecha de la carta previa.

La autorización es un documento independiente, descargable en PDF para firma y carga posterior. No se traslada una firma anterior, no se firma por el cliente ni se envía ante autoridades. Los campos del formato se procesan sin persistir borradores ni cambiar datos del espacio. Sólo el archivo firmado que el cliente carga se almacena con las protecciones, historial y revisión actuales.

Versionar los requisitos: las solicitudes existentes mantienen versión 1 y sus estados/documentos; las nuevas usan versión 2. Los reintentos y reenvíos de solicitudes antiguas conservan la versión y coherencia del correo. No se reabren expedientes completos ni se envían correos masivos por desplegar el cambio.

## Calidad y alcance

Formulario mobile-first dentro del portal, sin modal adicional, campos cómodos y acciones táctiles visibles. Mantener acceso por token vigente limitado al espacio, errores sanitizados y descargas por POST. Pruebas sin correos reales, firmas, cobros ni fixtures persistidos. Preservar y excluir de la publicación los siete archivos WIP previos de comercios aliados.

## Postulación pública: fallo de guardado (2026-12-22)

El formulario público debe conservar los datos cuando falla el guardado, liberar su estado de envío y permitir reintentar. Nunca mostrar consultas SQL, parámetros ni detalles internos al postulante, incluso si el backend aún es una versión anterior. Las validaciones accionables de campos y permisos conservan su código y mensaje; los fallos de persistencia reciben un mensaje controlado con referencia para soporte. Registrar sólo referencia, código de base y número de error, sin datos personales ni SQL.

Diagnosticar la causa real del INSERT mediante esquema, logs y reproducción aislada antes de aplicar migraciones o alterar valores. La captura aportada no muestra la causa final: no asumir columnas faltantes, un separador decimal ni una corrección del incidente sólo por sanear el mensaje. Prohibido probar con postulaciones persistidas en la base compartida o dejar fixtures. No cambiar cartas, requisitos documentales, repartos o proyecciones por esta corrección.

## Administración de estaciones — reasignación de propietario

Dentro de Editar estación, únicamente un administrador de plataforma activo puede cambiar el propietario. El selector busca usuarios activos por nombre, correo o empresa, mostrando el propietario actual y el nuevo sin requerir un ID manual. Solicita un motivo y confirmación explícita revocable; la reasignación es una acción independiente de Guardar cambios del formulario. Conservar el diseño mobile-first, el cuerpo desplazable y las acciones visibles, sin agregar modales superpuestos ni elementos al sidebar.

El servidor valida el rol, el usuario destino, el propietario esperado y la identidad de empresa. En estaciones de tenant, el destino debe ser administrador de esa misma empresa o administrador global; no se crean ni revocan membresías. El cambio sólo afecta la propiedad: no altera anfitrión del predio, contratos, participaciones crowdfunding, organización, red, tarifas, porcentajes, OCPP, EVSE ni conectores. El anterior pierde el acceso derivado de propiedad, pero conserva cualquier acceso legítimo independiente.

Rechazar mientras haya carga activa o pendiente, un inicio de carga vigente, conector ocupado/pendiente de desconexión, sobreestadía o liquidación en curso. Registrar propietario anterior, nuevo, actor, motivo y fecha UTC efectiva en historial append-only, dentro de la misma transacción que la actualización. Usar propietario esperado y referencia idempotente para evitar sobrescrituras y duplicados; errores seguros preservan la selección y el motivo para reintentar.

El historial guarda el último ID transaccional de la estación antes del cambio y serializa el corte con los creadores de sesiones. Los ingresos anteriores mantienen su propietario histórico, también si el crédito llega después del cierre físico; reportes, conteos y saldo pendiente no deben atribuirlos al nuevo dueño. Conservar saldos, movimientos, payouts y shares/liquidaciones existentes; no reconstruir ni volver a acreditar dinero. Crowdfunding sigue como rama independiente de la propiedad. Probar con callers y SQL efímero, nunca reasignar estaciones reales ni dejar fixtures en la base compartida.

## Guardado de la edición de estaciones

Los indicadores Activa, Pública y reporte SIEM se manejan como booleanos en el formulario y al guardar, incluso cuando los datos leídos de MySQL vienen como 0/1. Conservar explícitamente el valor falso/cero, sin sustituirlo por el predeterminado. Para clientes previamente cargados, el servidor acepta solamente true/false o los números exactos 0/1 y los transforma antes de permisos y persistencia; rechaza strings y otros valores. No cambiar permisos SIEM, horarios, propietario, tarifas, conectores ni otros campos por esta corrección. Desplegar a Railway mediante push a GitHub main o CLI, preservando todas las funcionalidades ya aprobadas y excluyendo WIP ajeno.

## Acceso operativo unificado

La operación web usa el origen canónico fijo `https://app.evgreen.lat`, donde se mantiene la conexión OCPP real. La navegación operativa desde `evgreen.lat` y `www.evgreen.lat` debe llegar a ese origen antes de consultar o ejecutar cargas, reservas, billetera y paneles. Conservar la ruta y los parámetros de identificación del QR/conector, sin transferir credenciales, cookies ni tokens de sesión entre dominios. En SPA se conservan anclas de navegación no sensibles; el salto HTTP vacía explícitamente el fragmento, porque el servidor no lo recibe y no puede descartar credenciales que el navegador heredaría. Puede requerirse una nueva autenticación en el origen canónico; no fabricar ni migrar sesiones.

Mantener la landing comercial y los formularios/documentos públicos por token en su dominio actual. No redirigir POST, callbacks OAuth/pagos, webhooks, endpoints de almacenamiento, WebSocket OCPP, ni flujos nativos en curso con su llave de autenticación. No cambiar DNS, servicios Railway, tarifas, saldos, estados de conectores ni cargadores como parte de esta unificación. Preview, localhost, staging y dominios de terceros no se convierten en producción por el guard.

Cubrir entrada HTTP y navegación SPA/PWA, incluido el inicio raíz de un usuario autenticado, antes de montar las pantallas operativas. El mapa y el inicio no deben resolver en procesos diferentes por el dominio elegido. Conservar todas las validaciones reales de WebSocket, saldo, reserva y selección de conector; no sustituir la comunicación por el indicador persistido de online. QA con middleware HTTP y renderizado/efectos reales usando servicios externos aislados; sin iniciar cargas reales ni dejar fixtures.
