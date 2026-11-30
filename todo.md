
## Espacios — corrección segura de fotografías (2026-10-13)

- [x] Permitir quitar fotos recién seleccionadas tanto en creación como en edición, sin enviar una solicitud de red; se revoca la URL temporal y se conserva una portada local cuando aún hay fotos.
- [x] Incorporar retiro de fotos persistidas para administración con control visible en escritorio/móvil, diálogo de confirmación accesible y estado de carga para evitar acciones accidentales o repetidas.
- [x] Validar pertenencia estricta `submissionId` + `photoId`, promover una portada determinista cuando corresponde y registrar la acción con actor, rol, tipo y metadatos mínimos, sin guardar URL/llave retirada en la bitácora.
- [x] Sincronizar de forma transaccional la galería de Espacios con el snapshot heredado de Crowdfunding para que una foto retirada o reclasificada no permanezca visible a inversionistas.
- [x] Aplicar y verificar migración aditiva 0065 (`space_photo_history`, 10 columnas); no se intenta borrado físico de storage no soportado, sino el retiro consistente de referencias aplicativas.
- [x] Validación: TypeScript, 14 pruebas focales, suite completa 246 archivos / 2.371 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), build productivo y ruta local `/admin/spaces` HTTP 200.
- [x] Guardar checkpoint `4b4f76f2`, publicar de forma segura en GitHub (`4b4f76f22`) y verificar Railway: staging #7032555484 y producción #7032555535 finalizaron `success`; `evgreen.lat` y `app.evgreen.lat` respondieron HTTP 200.
- [x] Confirmar el despliegue anterior de Crear Espacio: staging #7031639459 y producción #7031639357 finalizaron `success` después de restablecer la autorización GitHub.

## Espacios — márgenes seguros de la Ficha del Aliado (2026-10-13)

- [x] Corregir el desbordamiento de “Operación y demanda del punto” que invadía el footer de la Ficha del Aliado cuando el perfil técnico incluía suficientes filas.
- [x] Calcular dinámicamente si la sección supera la zona segura del pie en formato Letter; cuando ocurre, moverla a una página operativa dedicada con los mismos datos y contexto comercial.
- [x] Verificar visualmente una muestra con los datos reportados: el perfil técnico termina antes del pie y la operación queda íntegra dentro de sus márgenes.
- [x] Añadir regresiones para corte seguro y para perfiles con holgura.
- [x] Ejecutar validación integral: 246 archivos / 2.373 pruebas aprobadas, 5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada; build, TypeScript, revisión visual de la muestra y servicio local HTTP 200 correctos.
- [x] Guardar checkpoint `880b78d7`, publicar de forma segura en GitHub (`880b78d79`) y verificar Railway: staging #7032827147 y producción #7032827116 finalizaron `success`; `evgreen.lat` y `app.evgreen.lat` respondieron HTTP 200.

## Espacios — comisión del dueño en cero (2026-10-13)

- [x] Permitir 0% como comisión del aliado en el Prospecto de Inversión sin sustituirlo por 10%.
- [x] Aclarar en la interfaz que 0% aplica cuando el dueño del espacio es el mismo inversionista y no existe una comisión independiente.
- [x] Alinear los rangos de validación del reparto neto para admitir 0–100%, manteniendo la regla de que Inversor + EVGreen sumen exactamente 100%.
- [x] Ejecutar pruebas y QA sin escritura: normalizador de porcentaje con 0 válido, 247 archivos / 2.376 pruebas aprobadas, 5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada; TypeScript, build y servicio local HTTP 200 correctos. El navegador sandbox no conserva sesión administrativa y redirigió a inicio de sesión; no se generó ni guardó ningún prospecto.
- [x] Guardar checkpoint `9079cd66`, rebasar de forma segura sobre `ff671a4ed`, publicar en GitHub (`aa1e911e1`) y verificar Railway: staging #7054098159 y producción #7054098111 finalizaron `success`; `evgreen.lat` y `app.evgreen.lat` respondieron HTTP 200.

## Cotizaciones — acciones comerciales restauradas (2026-10-13)

- [x] Corregir el desajuste `status`/`quoteStatus` que hacía que los borradores se interpretaran visualmente como un estado inexistente y ocultaba Editar, Enviar correo, Aceptar y Rechazar.
- [x] Restaurar acciones comerciales visibles y etiquetadas para cotizaciones abiertas, con confirmación accesible antes de enviar correo o cerrar una cotización como aceptada/rechazada.
- [x] Hacer consistentes los filtros, métricas, transición a vista pública, permisos del asesor y reglas de edición/eliminación con el campo persistido `quoteStatus`.
- [x] No reportar envío exitoso ni cambiar el estado a enviada cuando el proveedor de correo rechaza la entrega.
- [x] Ejecutar validación sin escritura: 28 regresiones focales de ciclo de vida/PDF/email, suite completa 249 archivos / 2.384 pruebas aprobadas, 5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada; TypeScript, build y servicio local HTTP 200 correctos. El navegador del usuario no estuvo disponible para QA autenticado; no se enviaron correos ni se modificó ninguna cotización real.
- [x] Guardar checkpoint `728bd5c9`, rebasar de forma segura sobre `11ab4dda7`, publicar en GitHub (`f5743318a`) y verificar Railway: staging #7054521868 y producción #7054521793 finalizaron `success`; `evgreen.lat` y `app.evgreen.lat` respondieron HTTP 200.

## Cotizaciones — edición de componentes y cantidades (2026-10-13)

- [x] Cargar el detalle protegido de ítems al abrir Editar, en lugar de limitar el diálogo a datos del cliente y descuento.
- [x] Permitir agregar, retirar y ajustar cantidades de componentes del catálogo; mostrar subtotal, descuento, total y comisión recalculados antes de guardar.
- [x] Recalcular en el servidor de forma autoritativa los ítems, snapshots, totales y comisiones; conservar la edición sólo en cotizaciones abiertas y evitar productos no disponibles o cantidades inválidas.
- [x] Añadir 2 regresiones de recálculo/snapshots y validar sin escritura: 30 pruebas focales, suite completa 250 archivos / 2.386 pruebas aprobadas, 5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada; TypeScript, build y servicio local HTTP 200 correctos. No se modificó ninguna cotización real.
- [x] Guardar checkpoint `27b2c194`, rebasar de forma segura sobre `f5c97e55f`, publicar en GitHub (`11f21128f`) y verificar Railway: staging #7054778430 y producción #7054778421 finalizaron `success`; `evgreen.lat` y `app.evgreen.lat` respondieron HTTP 200.

## Impacto ambiental y preauditoría de carbono (2026-10-14)

- [x] Investigar marco Colombia: factores UPME 2024, ruta RENARE, protocolo Cercarbono, EcoRegistry y requisitos de MRV/adicionalidad; documentar fuentes y límites de elegibilidad.
- [x] Diseñar y aplicar migración 0066 con configuración versionada, lecturas solares con evidencia, costos fijos/variables, lotes de revisión y bitácora inmutable.
- [x] Crear panel administrativo **Impacto y Bonos** con energía entregada, solar asignable, tCO₂e estimadas, costos, proyección, punto de equilibrio, alerta de revisión y expedientes por lote.
- [x] Integrar perfil de usuario y landing de manera condicionada: no se muestra ningún impacto público hasta que administración lo publique explícitamente; las etiquetas aclaran que son estimaciones y no créditos emitidos.
- [x] Proteger contra doble atribución: se limita la generación solar al menor valor entre kWh cargados y lectura verificada, se exige evidencia para una lectura verificada y se bloquean períodos solapados por estación.
- [x] Validar sin crear lecturas, costos ni lotes operativos: prueba pública `carbon.publicSummary` responde HTTP 200 y mantiene `published:false`; pruebas focales de asignación solar/economía y suite completa 251 archivos / 2.390 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), TypeScript, build, esquema aplicado y servicio local HTTP 200 correctos. El navegador autenticado no pudo abrir el preview temporal durante la recuperación del sandbox.
- [x] Guardar checkpoint `6672a3b2`, rebasar de forma segura sobre `a37150f9`, publicar en GitHub (`0bc645416`) y verificar Railway: staging #7077184725 y producción #7077185493 finalizaron `success`. `app.evgreen.lat` respondió HTTP 200 y el endpoint público devolvió `published:false`, por lo que no se publicaron métricas sin habilitación explícita. El dominio histórico `evgreen.lat` no enruta su API al servicio Railway (HTTP 404), por lo que no se usa para confirmar el módulo de aplicación.

## Navegación — búsqueda rápida de módulos (2026-10-14)

- [x] Incorporar búsqueda contextual en el menú administrativo, que filtra los módulos permitidos por rol sin alterar permisos ni rutas.
- [x] Hacer la búsqueda tolerante a mayúsculas, acentos y sinónimos operativos (por ejemplo, “ocupación”, “sobreestadía”, “carbono” y “OCPP”).
- [x] Agregar atajos `Ctrl/Cmd + K` y `/`, botón de búsqueda en la barra colapsada, limpieza con `Esc`, contador de resultados y estado vacío accesible.
- [x] Cerrar automáticamente el panel móvil al seleccionar un resultado y conservar el menú completo al limpiar la consulta.
- [x] Validar sin mutar datos: 3 regresiones focales de normalización/alias, suite completa 253 archivos / 2.396 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), TypeScript, build, diff y servicio local HTTP 200 correctos. El navegador del usuario mostró la pantalla pública sin sesión administrativa, por lo que no se modificó ningún registro durante la QA.
- [x] Guardar checkpoint `eb2f33ca`, rebasar de forma segura sobre `d4ef7d0a`, publicar en GitHub (`810a80d26`) y verificar Railway: staging #7078066832 y producción #7078066778 finalizaron `success`.

## Impacto ambiental — movilidad y solar separados (2026-10-14)

- [x] Identificar el origen del valor cero: existen 9.735,7 kWh OCPP completados, pero no hay lectura solar verificada y el factor de desplazamiento EV está deliberadamente desactivado/sin fuente en la configuración auditada.
- [x] Mantener separados el impacto operativo estimado por movilidad eléctrica y el impacto solar atribuible; no sumarlos ni tratarlos como créditos, porque representan líneas metodológicas distintas.
- [x] Exponer la configuración auditada de factor operativo EV, con fuente obligatoria al habilitarla, y mostrar la estimación por movilidad sobre todos los kWh entregados sin alterar el cálculo de elegibilidad/venta de créditos.
- [x] Mostrar en administración, perfil y estadísticas públicas la etiqueta de alcance correcta, diferenciando “movilidad estimada”, “solar atribuible” y “créditos verificados”.
- [x] Validar sin cambiar factores ni publicar métricas nuevas: 6 regresiones focales de asignación solar, movilidad habilitada/deshabilitada y punto de equilibrio; suite completa 253 archivos / 2.398 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), TypeScript, build, diff y servicio local HTTP 200 correctos. La respuesta pública mantiene el factor operativo deshabilitado y no inventa tCO₂e.
- [x] Guardar checkpoint `59a03a57`, rebasar de forma segura sobre `c88e02e7`, publicar en GitHub (`82a90154a`) y verificar Railway: staging #7078772174 y producción #7078772175 finalizaron `success`; `app.evgreen.lat` respondió HTTP 200 y conserva `operationalImpactEnabled:false`, por lo que ninguna tonelada se inventó ni publicó al habilitar el código.

## Protocolo carbono — configuración preauditada (2026-10-14)

- [x] Investigar y documentar VM0038 v1.1/VMD0049 de Verra, ISO 14064-2/3, RENARE/Resolución 1447, Cercarbono, EcoRegistry, UPME Resolución 000085 de 2026 y FECOC.
- [x] Confirmar que los factores UPME aplicables son 0,220 tCO₂e/MWh para inventarios y 0,660 tCO₂e/MWh para proyectos solares/eólicos de primer período de acreditación; no son un factor universal de reducción por recarga EV.
- [x] Confirmar que la base actual registra 9.735,7452 kWh OCPP completados, 416 sesiones y ninguna lectura solar verificada; no es correcto crear créditos ni toneladas solares a partir de esos kWh sin la evidencia/metodología requerida.
- [x] Aplicar la opción 1 aprobada: configuración `EVG-COL-VM0038-PRE-1.0` en estado `PRE_AUDIT`, factores UPME 2024 (0,220 de inventario y 0,660 solar), factor de movilidad deshabilitado, sin precio/comisión/volumen de venta y sin crear créditos. La bitácora registra la decisión administrativa y el endpoint público confirma 9.735,7452 kWh, 0 kWh solares verificadas y 0 tCO₂e publicadas.

## Impacto ambiental — cálculo preauditado por vehículo (2026-10-14)

- [x] Auditar los perfiles reales: 12 vehículos activos y 9 modelos; 10 tienen batería, solo uno tiene autonomía y 1.882,3792 kWh de sesiones completadas se asocian de forma conservadora al vehículo predeterminado vigente de cinco usuarios.
- [x] Investigar fichas primarias de BYD, AVATR, Nissan y Renault; conservar sin inferir los consumos que los fabricantes no publican y usar únicamente valores/modelos con fuente explícita.
- [x] Adoptar línea base Colombia por segmento: automóvil gasolina 40 km/gal y camioneta/SUV gasolina 22 km/gal del Balance de Energía Útil UPME, con 8,808 kgCO₂/galón de gasolina motor FECOC/UPME; descontar el factor de red 0,220 tCO₂e/MWh.
- [x] Implementar una matriz editable de factores por modelo/segmento y calcular tCO₂e preauditadas solo sobre sesiones vinculadas a un vehículo predeterminado, mostrando cobertura, fuente y condición provisional; no crear créditos ni habilitar venta.
- [x] Aplicar migración 0067 e inyectar cinco factores auditados sin tocar sesiones: BYD Sealion 7/alias, AVATR 11, Renault Kwid E-Tech y BYD Yuan Up. Quedan 5 bitácoras de siembra; 1 es específica del modelo y 4 están marcadas `NEEDS_REVIEW` con su fuente y limitación visibles.
- [x] Validar: 9 regresiones focales de cálculo/solar, suite completa 255 archivos / 2.407 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), TypeScript, build y diff correctos. La instancia aislada devuelve 9.735,7452 kWh totales, 1.882,3792 kWh vinculados a cinco perfiles (19,33% de cobertura) y 3,0999 tCO₂e preauditadas; solar permanece en 0 al no haber mediciones verificadas.
- [x] Guardar checkpoint `c80065ae`, integrar de forma segura los cambios compartidos, publicar en GitHub (`982c83bd7`) y verificar Railway: staging #7081074502 y producción #7081074521 finalizaron `success`. Producción responde HTTP 200 con 3,0999 tCO₂e preauditadas, 19,33% de cobertura y estado `PRE_AUDIT`; solar permanece en 0 sin medición verificada.

## Contratos — descarga PDF y búsqueda (2026-10-17)

- [x] Hacer visible una búsqueda única para cola de sitios pendientes y expedientes creados, por sitio, empresa/EDS, código, ciudad, número contractual, plantilla o estado.
- [x] Reemplazar la apertura de URL por una descarga explícita y compatible con Android/iOS, a partir del PDF congelado del expediente, sin regenerarlo ni cambiar su contenido.
- [x] Proteger la descarga con el mismo permiso administrativo y registrar el evento de descarga en el expediente, sin exponer una URL de almacenamiento.
- [x] Validar sin crear contratos ni descargar expedientes reales: 22 regresiones focales de búsqueda, descarga inmutable, PDF y responsive; suite completa 255 archivos / 2.407 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), TypeScript, build, diff y servicio local HTTP 200 correctos. El navegador autenticado no estuvo disponible; no se descargó ni alteró ningún expediente real durante QA.
- [x] Guardar checkpoint `dd99a304`, integrar de forma segura los cambios remotos compartidos, publicar en GitHub (`25fb4899d`) y verificar Railway: staging #7135420457 y producción #7135420466 finalizaron `success`. `app.evgreen.lat/admin/contracts` responde HTTP 200 y la descarga sin sesión responde 401, confirmando que el PDF no es público.

## Espacios — reparto editable y campos numéricos (2026-10-17)

- [x] Conservar la preconfiguración EDS de 60% inversionista / 40% EVGreen sobre el margen neto, sin permitir que un análisis IA histórico la sustituya.
- [x] Hacer editables Inversor y EVGreen para acuerdos particulares; validar en cliente y servidor que ambos sumen exactamente 100% antes de generar el prospecto.
- [x] Permitir borrar temporalmente cualquier porcentaje o parámetro del prospecto para reescribirlo, sin restablecer silenciosamente 10%, 1.800, 850 ni 0 durante la edición.
- [x] Mantener 0 como un valor válido y bloquear solo la generación mientras el reparto esté incompleto o inválido; los campos vacíos opcionales vuelven a los supuestos vigentes del servidor únicamente al generar.
- [x] Validar sin generar prospectos ni modificar Espacios: 17 regresiones focales de porcentajes, condición financiera y proyección; suite completa 255 archivos / 2.409 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), TypeScript, build, diff y servicio local HTTP 200 correctos. El navegador autenticado no estuvo disponible para la QA visual; no se creó ni alteró ningún Espacio.
- [x] Guardar checkpoint `e0fcec13`, integrar de forma segura los cambios remotos compartidos, publicar en GitHub (`d03741424`) y verificar Railway: staging #7146146247 y producción #7146146198 finalizaron `success`; `app.evgreen.lat/admin/spaces` y `evgreen.lat/admin/spaces` responden HTTP 200.

## Espacios — experiencia mobile-first (2026-10-18)

- [x] Rediseñar la galería a pantalla completa para móvil: imagen desde la zona superior útil, cabecera compacta, contador visible, objetivos táctiles de 48 px, miniaturas compactas con scroll horizontal y navegación por gestos/teclado.
- [x] Convertir detalle, creación, edición y Prospecto PDF en superficies a pantalla completa bajo `sm`, con cabeceras fijas, áreas seguras y desplazamiento interno que no queda por detrás de la barra del sistema.
- [x] Mantener Guardar, Crear y Generar/Descargar anclados en el borde inferior del móvil; preservar sus dimensiones de diálogo originales en escritorio.
- [x] Hacer explícito el botón “Ver” en tarjetas móviles de Espacios para evitar zonas de toque ambiguas y mantener selección masiva independiente.
- [x] Añadir regresiones estáticas de responsive, galería y accesibilidad.
- [x] Validar sin modificar Espacios: 11 regresiones focales de galería, fotos y responsive; suite completa 256 archivos / 2.412 pruebas aprobadas (5 suites y 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada), TypeScript, build, diff y servicio local HTTP 200 correctos. El navegador de QA no estuvo disponible y Chromium headless quedó bloqueado en el sandbox, por lo que se detuvo sin iniciar sesión ni alterar datos.
- [x] Guardar checkpoint `5d993c36`, integrar de forma segura los cambios remotos compartidos, publicar en GitHub (`f2b4cc31f`) y verificar Railway: staging #7157693301 y producción #7157693278 finalizaron `success`; `app.evgreen.lat/admin/spaces` y `evgreen.lat/admin/spaces` responden HTTP 200.

## Reservas — tarifa bloqueada, acceso del titular y telemetría AC (2026-10-20)

- [x] Auditar lectura operativa sin escritura: la reserva y sesión de EVG Diamante están vinculadas, pero la tarifa no queda congelada desde la reserva y la última lectura AC persistida es previa a la pantalla; no se deben simular kWh/potencia.
- [x] Bloquear una tarifa de reserva trazable (kWh y cargo de conexión) al confirmar la reserva y propagarla a la transacción/recibo cuando el titular inicia dentro de su ventana.
- [x] Mostrar de manera inequívoca la tarifa congelada al reservar y al iniciar, y diferenciar la estimación temporal antes de confirmar de la tarifa que ya quedó protegida.
- [x] Marcar el conector reservado como seleccionable en morado únicamente para su titular, con entrada directa desde la reserva al EVSE específico; mantenerlo bloqueado para terceros.
- [x] Recuperar por base de datos la última telemetría disponible de AC y presentar potencia/energía real si existe; cuando no hay lectura nueva, mostrar la antigüedad y diagnóstico OCPP en vez de cero engañoso o datos inventados.
- [x] Congelar tanto COP/kWh como el cargo de conexión en la reserva; al iniciar y al liquidar la sesión, OCPP 1.6, OCPP 2.0.1 y el puente legado priorizan esos importes, incluyendo un valor válido de COP 0.
- [x] Solicitar `TriggerMessage(MeterValues)` después del arranque AC por los dos puentes OCPP, sin fabricar kWh/potencia si el equipo no responde y preservando la secuencia de respuesta OCPP.
- [x] Añadir 8 regresiones de prioridad de precios, acceso exclusivo del titular y payloads OCPP; validación integral: 259 archivos / 2.420 pruebas aprobadas, 5 suites y 7 pruebas omitidas sin `TEST_DATABASE_URL` aislada, TypeScript, build y `git diff --check` correctos. Se verificaron las cuatro columnas de la migración 0068 en el esquema real mediante una consulta de solo lectura; no se creó ninguna reserva, cobro ni comando OCPP. El navegador sandbox no estuvo disponible para QA visual autenticada.
- [x] Guardar checkpoint `e266b103`, rebasar de forma segura sin sobrescribir cambios concurrentes y publicar en GitHub (`5c7ccbb4f`). Railway confirmó staging #7217356306 y producción #7217356287 en `success`; las rutas públicas de carga y estaciones de `app.evgreen.lat` respondieron HTTP 200.

## Reservas — comprobante y vigilancia AC

- [x] Añadir comprobante PDF descargable para el titular de una reserva, disponible en la reserva activa, próximas reservas, historial e incidencias de disponibilidad. El endpoint exige autenticación y propiedad del expediente, compone el PDF únicamente en memoria, no muta reserva/transacción/saldo y no presenta una carga como cobrada hasta que el cargador la confirme finalizada.
- [x] Crear vigilancia durable de telemetría de cargas AC activas: período de gracia inicial de 10 minutos, alerta al NOC después de 10 minutos y criticidad desde 30 minutos. La alerta incluye sesión, conector y última lectura; se deduplica por sesión, se auto-resuelve con la primera lectura nueva y nunca detiene ni liquida automáticamente una carga.
- [x] Aplicar migración aditiva `0069_active_ac_telemetry_alerts.sql` y verificar columnas, tipo `NO_TELEMETRY` e índices en la BD sin modificar reservas, transacciones ni datos de usuario.
- [x] Validar PDF de datos ficticios renderizado en una hoja Carta, con márgenes y pie visibles. Validación técnica: TypeScript, 28 regresiones focales y suite completa (261 archivos / 2.430 pruebas aprobadas; 5 suites de integración y 7 pruebas omitidas de forma segura sin base aislada), build productivo y `git diff --check` aprobados.
- [x] Guardar checkpoint `76e3a180c`, integrar sin sobrescribir cambios concurrentes y publicar con el script seguro. Railway confirmó staging #7218530712 y producción #7218530846 en `success`; las rutas públicas de aplicación, reservas y mapa responden HTTP 200.

## Carga activa — banner y protección operacional

- [x] Auditar la carga reportada sin modificar datos: la transacción `1140168` (EVG Diamante / conector 1) fue cancelada por `AUTO_CLEANUP` mientras el conector seguía en `CHARGING`, aunque no tenía kWh medidos ni un cobro de energía confirmado. Esta desalineación retiraba el banner de la aplicación.
- [x] Restaurar únicamente esa sesión bajo condiciones estrictas: se exigió el mismo titular/conector, cancelación automática, cero kWh y estado físico activo; se restablecieron los tres estados históricos, el vínculo `currentTransactionId/currentUserId` y se registró el evento `RECOVERY` en `evse_state_log`. No se creó una sesión, no se cobró ni se alteró el saldo.
- [x] Evitar la recaída: la limpieza automática ahora conserva cualquier sesión cuyo propio conector siga reportando `CHARGING`, `PREPARING` o suspensión activa y cuyo `currentTransactionId` coincida; los inicios manuales, OCPP 1.6, OCPP 2.0.1 y simulados persisten dicho vínculo. Se declaró y sincroniza además la tercera columna histórica `transactionStatus` (camelCase), junto con `status` y `transaction_status`, en toda creación, actualización y cierre idempotente.
- [x] Validar: 6 suites focales / 25 pruebas aprobadas; suite completa con 262 archivos / 2.433 pruebas aprobadas y 5 suites / 7 pruebas omitidas de forma segura sin `TEST_DATABASE_URL` aislada, más la regresión de las tres columnas históricas y suite completa posterior (262 archivos / 2.433 pruebas aprobadas); TypeScript, build y `git diff --check` correctos. Consulta final de solo lectura confirma la sesión `1140168` en `IN_PROGRESS`, sin `endTime`, los tres estados consistentes y el conector ligado a ella en `CHARGING`.
- [x] La prevención quedó incluida en el checkpoint publicado `76e3a180c`: Railway confirmó staging #7218530712 y producción #7218530846 en `success`. La restauración puntual se confirmó por lectura y no se alteraron saldos, cobros ni otras sesiones.

## Monitor de carga — potencia por energía y datos técnicos transparentes (2026-10-21)

- [x] Auditar en solo lectura la sesión activa `1140168`: la estación transmite periódicamente `Energy.Active.Import.Register` y el ID OCPP `1023` está correctamente asociado al EVSE `150001`; no transmite `Power.Active.Import`, `Current.Import` ni `Voltage`. El `meterStart` persistido (`3.643.078 Wh`) es mayor que las muestras observadas, por lo que no es una referencia apta para liquidar esta sesión sin conciliación.
- [x] Reconstruir exclusivamente para la gráfica la energía relativa desde la primera lectura cuando `meterStart` es inconsistente, y derivar potencia sólo del delta de energía y los timestamps OCPP. Las lecturas decrecientes/reset no generan potencia ficticia y el cero inicial legítimo sigue siendo válido.
- [x] Conservar `powerKw=null` cuando el cargador no informó `Power.Active.Import`; distinguirlo de una potencia cero medida y no convertir estimaciones en una medición persistida. La curva etiqueta los puntos estimados y el monitor muestra corriente/voltaje como “No reportado por el cargador” cuando faltan.
- [x] Impedir que una referencia energética anómala altere `kwhConsumed`, costos, saldo o liquidación; el monitor conserva el total comercial persistido y advierte que está en conciliación. No se modificaron transacciones, saldos, reservas, precios ni la configuración del cargador durante el diagnóstico.
- [x] Restringir la correlación de MeterValues a estación + EVSE + `transactionId` OCPP activo, tanto en el puente legado como en el CSMS dual; se elimina la selección por orden de una carga activa de la estación.
- [x] Validar sin escritura operativa: 10 regresiones puras de telemetría, 21 de sesión activa, 3 de correlación OCPP y 28 del CSMS dual; suite completa `263` archivos / `2.442` pruebas aprobadas (`5` suites / `7` pruebas omitidas de forma segura), TypeScript, build y `git diff --check` correctos.
- [x] Guardar checkpoint `61ba3c21`, rebasar de forma segura sobre `github/main` sin sobrescribir cambios concurrentes y publicar como `9e9da573e` mediante push normal. Railway confirmó el despliegue exitoso; `evgreen.lat`, `evgreen.manus.space` y `greenevplat-ucurociz.manus.space` entregan la huella del monitor `ChargingMonitor-BJ4QN9IC.js` del build validado y responden `/api/health` con `healthy`. No se enviaron comandos OCPP ni cambios de configuración al cargador.

## Hotfix crítico — consumo facturable con meterStart OCPP inconsistente (2026-10-21)

- [x] Auditar sin escritura la sesión activa `1140168` / transacción OCPP `1023`: `meterStart=3.643.078 Wh` es posterior a la primera muestra de esa misma transacción (`3.597,9510 kWh`). A las `13:23:46Z`, la última lectura verificable fue `3.644,8280 kWh`; el consumo mínimo observado es `46,8770 kWh`, no `1,0220 kWh` ni los `0,66 kWh` mostrados previamente.
- [x] Crear un resolver puro y común de consumo facturable. Cuando el inicio OCPP es inconsistente, preserva ese valor crudo para auditoría y usa sólo el incremento desde la primera muestra energética persistida de la misma sesión. Una muestra ausente o regresiva no produce kWh/cobro inventado; la precisión se conserva a cuatro decimales.
- [x] Aplicar la regla en MeterValues, StopTransaction y cierre local, tanto para el puente OCPP legado como para OCPP 1.6 del CSMS dual. Se corrigió además la comparación Wh/kWh del flujo dual y el monitor se rehidrata desde las lecturas de BD para mostrar el consumo/costo observados después de reinicios o múltiples instancias.
- [x] Validar sin tocar la sesión, cargador, saldo ni configuración: el procedimiento real del monitor para el titular devuelve `46,88 kWh`, `$82.113 COP`, conexión `$2.000`, potencia `4,4 kW`, corriente y voltaje `null`, con fuente `first_session_sample`. La cifra cubre sólo energía observada desde la primera lectura y no reclama estimar los minutos anteriores.
- [x] Ejecutar TypeScript, 68 regresiones focales (incluido el caso exacto `3.597,9510 → 3.644,8280 = 46,8770 kWh`), suite completa con `263` archivos / `2.447` pruebas aprobadas (`5` archivos / `7` pruebas omitidas de forma segura), build y `git diff --check` correctos.
- [x] Publicar el checkpoint funcional como `4c066e2b8` mediante push normal, tras rebase seguro sobre `github/main`; sin force-push. Railway/hosting confirmó el despliegue y `evgreen.lat`, `evgreen.manus.space` y `greenevplat-ucurociz.manus.space` responden `/api/health` con `healthy` y entregan el bundle `ChargingMonitor-D6dOOIiv.js` esperado. No se enviaron órdenes OCPP ni se modificaron manualmente la sesión, su saldo o su facturación.

## Hotfix móvil — edición y carga de fotos en Espacios (2026-10-21)

- [x] Corregir el diálogo «Editar espacio»: antes, encabezado, formulario y pie compartían un único contenedor con scroll y el `DialogFooter` `sticky` se superponía sobre «Agregar nuevas fotos» y «Cancelar» en Android.
- [x] Separar la pantalla en encabezado fijo, cuerpo con scroll interno y pie independiente. El cuerpo tiene `min-h-0` y `overflow-y-auto`; el pie ya no es `sticky`, conserva la zona segura inferior de Android y los botones quedan siempre fuera del área de carga de fotos.
- [x] Conservar encabezado, botón de cierre, acciones táctiles, orden de los botones y vista de escritorio; no se modificaron datos de Espacios ni se ejecutaron cargas de fotos durante QA.
- [x] Validar: regresión específica del editor y selección de fotos aprobadas; TypeScript, build, suite completa `263` archivos / `2.447` pruebas aprobadas (`5` archivos / `7` pruebas omitidas de forma segura) y `git diff --check` correctos.

- [x] Ajustar el breakpoint de tablet del editor de Espacios: `sm` ya no hereda el límite `max-w-2xl` ni la altura de escritorio. Entre móvil y `xl` el diálogo usa el viewport menos 2rem; sólo en escritorio grande se limita a 72rem. Se agregó una regresión que verifica esta política. Validado con TypeScript, build y suite completa `263` archivos / `2.448` pruebas aprobadas, sin crear ni modificar Espacios o fotos.

## Espacios — superficie de detalle para tablet (2026-10-23)

- [x] Corregir el modal de detalle de Espacios que seguía limitado a `max-w-4xl` en tablet: desde `sm` usa el ancho y alto útiles del viewport con márgenes seguros; el máximo de 72rem queda reservado para escritorio `xl`.
- [x] Aplicar la misma superficie al estado de carga del detalle, evitando que el usuario vea una ventana pequeña antes de que lleguen los datos.
- [x] Mantener la experiencia móvil como superficie completa y los botones/acciones existentes sin cambiar datos ni permisos.
- [x] Añadir regresión específica para el detalle de tablet. Validación: TypeScript, 5 pruebas responsive focales, suite completa 263 archivos / 2.449 pruebas aprobadas (5 archivos y 7 pruebas omitidas) y build productivo; no se modificaron Espacios ni fotografías.

## Gestor comercial — comisión editable sin fallback silencioso (2026-10-26)

- [x] Corregir el contrato entre el diálogo de Espacios y la API: el cliente ahora envía `gestorCommissionPercent` en lugar de la clave errónea `commissionPercent`, que Zod descartaba y reemplazaba con el default 3,75%.
- [x] Convertir la comisión en una entrada temporalmente vaciable y editable: admite `0`, `3.75` o `3,75`, preserva dos decimales y muestra una validación clara para valores vacíos, no numéricos, mayores a 30% o con más de dos decimales. El 3,75% queda sólo como sugerencia inicial al vincular por primera vez.
- [x] Eliminar el `as any` que ocultaba el contrato incorrecto y endurecer los procedimientos de Espacio/Estación: comisión obligatoria, 0–30%, dos decimales y objeto Zod estricto que rechaza claves mal escritas en vez de aplicar una comisión por defecto.
- [x] Validar sin modificar gestores, Espacios, estaciones ni comisiones reales: TypeScript, 13 regresiones focales de entrada/contrato/cálculo, suite completa 264 archivos / 2.453 pruebas aprobadas (5 archivos y 7 pruebas omitidas) y build productivo correctos.

## Acceso web — entrada explícita a la cuenta (2026-10-27)

- [x] Corregir la ambigüedad de acceso en navegador móvil: la landing conserva sus CTA comerciales, pero ahora expone un enlace visible, accesible y táctil de **“Iniciar sesión”** hacia `/login`.
- [x] Crear `/login` como alias canónico de servidor: responde `302` fijo a `/api/auth/login` antes del fallback de la SPA, sin destinos dinámicos ni retorno abierto. Con ello Auth0 conserva el mismo `state`, cookie HTTP-only, callback y la redirección por rol ya existentes.
- [x] Añadir respaldo de cliente para PWA con shell cacheado y reemplazar la landing comercial por la pantalla explícita de acceso cuando una ruta protegida se visita sin sesión. No se cambia el flujo Capacitor (`platform=mobile`, `sk`, claim ni esquema nativo).
- [x] Validar sin usar credenciales ni crear sesiones: TypeScript, 7 regresiones focales (incluido HTTP 302 y rechazo de `next` externo), comprobación local `/login` → `/api/auth/login` → Auth0, suite completa 266 archivos / 2.458 pruebas aprobadas (5 archivos y 7 pruebas omitidas) y build productivo correctos. Los avisos de mocks del simulador son preexistentes y no fallos de la suite.

## Hotfix Railway — arranque y healthcheck de producción (2026-10-27)

- [x] Diagnosticar el despliegue del acceso: Railway completó build y deploy, pero agotó el healthcheck de red a los 31 s antes de que la instancia abriera el puerto; la versión previa siguió sirviendo tráfico.
- [x] Evitar que la verificación idempotente de tablas/columnas contractuales retrase `server.listen`: se ejecuta en segundo plano después de abrir el puerto y conserva la misma promesa que el router de Contratos espera antes de realizar cualquier operación contractual. Los fallos permanecen registrados y no se silencian.
- [x] Alinear Railway con el margen real del contenedor: `/api/health` se mantiene como healthcheck y su plazo externo aumenta de 30 a 90 segundos. No se cambian datos, sesiones, cargadores, tarifas ni autenticación.
- [x] Añadir regresión de arranque/configuración. Validado con TypeScript, 5 archivos / 28 pruebas focales, suite integral 267 archivos / 2.460 pruebas aprobadas (5 archivos y 7 pruebas omitidas), build productivo y `git diff --check` correctos.

## App Android — apertura y recuperación de login OAuth (2026-10-27)

- [x] Confirmar que no es una caída de Auth0: el servidor redirige correctamente a Auth0 y el descubrimiento OIDC responde. El bloqueo de “Iniciando sesión…” era una carrera local de Custom Tabs en Android.
- [x] Eliminar el cierre preventivo de `Browser` antes de abrir Auth0; dicho cierre podía emitir `browserFinished` sobre la nueva llave temporal `login_sk`, consumirla y mostrar una sesión inexistente antes de abrir la pantalla de acceso.
- [x] Correlacionar el cierre de Custom Tab con el intento activo (`evgreen_native_login_active`), reclamar token sólo tras una apertura confirmada, anunciar autenticación sólo si existe token y limpiar el intento ante error, cancelación, deep-link o logout explícito.
- [x] Unificar el botón de acceso manual con el mismo flujo seguro; ya no puede caer en `localhost` ni perder la llave temporal de recuperación.
- [x] Subir la versión de release a **1.5.2** (Android `versionCode 31`; iOS build 6) y sincronizar el bundle productivo con Android. Preflight de Firebase/Push aprobado y el bundle embebido contiene la salvaguarda sin `Browser.close()` preventivo.
- [x] Validar: TypeScript, 11 regresiones focales de autenticación, suite integral 268 archivos / 2.463 pruebas aprobadas (5 archivos y 7 pruebas omitidas), build web y sincronización Android correctos. La compilación Gradle local no pudo completarse porque este sandbox no tiene Android SDK ni `android/local.properties`; no es un fallo del código ni se generó/publicó un APK o AAB. La subida a Google Play queda pendiente de disponer de un entorno de release firmado y de aprobación explícita.

## Energía OCPP y avisos de inicio — incidente 2026-11-03

- [x] Auditar en solo lectura la sesión 1170001: StartTransaction y Trigger entregaron 3.678,619 kWh; la primera lectura periódica retrocedió a 3.670,719 kWh y luego creció. Restar siempre la referencia alta dejaba energía/costo de energía en cero. El contador inicial crudo se conserva para auditoría.
- [x] Centralizar energía facturable por tramos de incrementos medidos: no cobrar cruces negativos, descartar saltos incompatibles con potencia nominal/tiempo, conservar incrementos previos y posteriores a resets y colapsar reenvíos/timestamps conflictivos. Sin integrar potencia, estimar huecos o sustituir lecturas de otro conector/exportación. Monitor, ambos puentes OCPP 1.6 y cierre local usan la misma regla; la curva ya no se queda en cero tras el retroceso.
- [x] Conservar todas las lecturas de energía de los mensajes agrupados y el contexto Trigger/Periodic real. Mantener el precio por kWh y cargo de conexión congelados en la sesión; la memoria no puede reemplazar el snapshot persistido. La ingesta conserva cuatro decimales de kWh.
- [x] Auditar los avisos: el de COP 1.349/kWh corresponde al 3/11 y el de COP 1.196/kWh al 2/11; no se demostró duplicación de importes para la misma sesión. Añadir fecha/hora local explícita, ID de sesión, evento y tarifa congelada desde la fila persistida; reservar el aviso bajo bloqueo de transacción, compartido por ambos puentes. Contener reintentos también en StartTransaction dual; soporte notifica una solicitud pendiente, no otro inicio confirmado.
- [x] Reducir a cinco minutos la vigencia de los pushes de inicio, agrupar el aviso más reciente en Android/iOS/web y deduplicar el eventId en el service worker con almacenamiento acotado. No suprimir alertas de saldo/errores ni presentar aceptación del proveedor como entrega al teléfono.
- [x] Validación: TypeScript; 9 archivos / 206 regresiones focales; suite completa 273 archivos / 2.584 pruebas aprobadas (5 archivos y 7 pruebas omitidas), build productivo y diff correctos. QA del procedimiento real getActiveSession en lectura: 2026-11-03T19:03:33Z, 3,814 kWh observados, costo mostrado COP 7.145, precio COP 1.349/kWh y conexión COP 2.000; corriente y voltaje null, meterStart intacto. No se crearon fixtures, comandos OCPP, sesiones, cobros o mensajes de prueba ni se ajustaron liquidaciones anteriores.
- [x] Publicar checkpoint funcional e9c9a7da mediante push normal 1404792b5, rebasado sin sobrescribir historial. Railway confirmó producción #7528036358 en success el 2026-11-03T19:10:47Z y los checks de los tres servicios en success; el dominio productivo respondió healthy y el worker incorpora el identificador de eventos. A las 19:17Z la sesión 1170001 seguía IN_PROGRESS con 4,5890 kWh, COP 6.190,56 de energía + COP 2.000 de conexión = COP 8.190,56, precio congelado 1.349 y meterStart intacto, actualizado por lecturas reales sin orden ni regularización manual. El primer verificador falló por parseo del output del CLI, no por Railway; se confirmó después directamente por estado de despliegue, HTTP y lectura de datos. El hueco inicial tras el contador inconsistente no se cobra sin evidencia; requiere revisión del firmware/contador del fabricante. Cualquier recuperación de dinero de sesiones completadas exige aprobación y conciliación independientes.

## Resumen tras desconexión física — 2026-11-04

- [x] Reproducir en lectura la transacción 1170006 (COMPLETED, 31,9220 kWh, COP 37.241,89). El endpoint real transactions.getById lanza TypeError porque endTime es texto TIMESTAMP de Drizzle y se intenta llamar toISOString directamente; el cliente lo oculta como “Transacción no encontrada”. No hay pérdida de la fila ni necesidad de repetir el cobro.
- [x] Reutilizar la serialización de fechas para Date/texto, interpretar TIMESTAMP SQL sin offset como UTC y retornar ambos extremos en ISO; retirar la supresión de TypeScript y calcular duración segura (398 min en el caso real). La query conserva autorización del titular/admin/staff, estados, energía, tarifa congelada e importes; no cambia esquema ni liquidación.
- [x] Validar enlace completo como entero positivo; distinguir NOT_FOUND, FORBIDDEN, autenticación, enlace inválido y fallos internos/red. Agregar Reintentar consulta sólo como lectura, esperar la hidratación y todos los reintentos iniciales, preservar un recibo cacheado ante fallo transitorio y bloquearlo ante pérdida de permisos. El estado IN_PROGRESS sigue esperando confirmación física con botones de actualización/historial; nunca se cobra al pulsarlos.
- [x] Validar sin datos de prueba ni comandos: TypeScript, 5 archivos / 24 pruebas focales (incluido el procedimiento tRPC real mockeado y render de la pantalla real), suite integral 276 archivos / 2.601 pruebas aprobadas (5 archivos / 7 pruebas omitidas), build y diff correctos. Consulta de lectura del procedimiento con la fila real devuelve inicio 2026-11-04T01:48:15Z, fin 2026-11-04T08:26:17Z, estado COMPLETED, 398 min, 31,92 kWh y COP 37.241,89, sin escritura de datos ni cobro repetido.
- [x] Guardar checkpoint a0277808 y publicar por push normal f599ccd18, rebasado sin sobrescribir historial. Railway confirmó producción #7541702881 en success, API healthy y el bundle público de ChargingSummary incorpora la corrección. Endpoint getById sin sesión responde HTTP 401 UNAUTHORIZED; no se emitieron tokens ni se abrió una sesión real para QA (la autenticación actualiza lastSignedIn). El detalle autenticado se verificó por caller de sólo lectura con la fila real y con middleware real aislado en tests, no mediante un login productivo. Se mantienen el importe y el registro completados, sin comandos, escrituras operativas o cobros nuevos. La corrección del servidor aplica también a clientes nativos existentes; las mejoras visuales están publicadas en web y requieren el siguiente bundle nativo para apps que usen assets embebidos.

## Ficha del Aliado — valor del ecosistema EVGreen (2026-11-20)

- [x] Incorporar una página comercial después de la portada con monitoreo operativo/portal del aliado, tarifas dinámicas, impacto CO₂ estimado, puntos y branding.
- [x] Auditar el código y distinguir el portal financiero host del monitoreo operativo pendiente de habilitación para ese rol; distinguir el canje vigente a saldo de la expansión a servicios afiliados.
- [x] Mantener las estimaciones ambientales separadas de créditos certificados y del solar atribuible; no cambiar proyecciones, repartos ni programa solar.
- [x] Validar 15 regresiones focales, TypeScript y build; QA sin DATABASE_URL: 271 suites / 2.570 pruebas aprobadas y 5 suites / 7 pruebas omitidas por su guardia. Se excluyeron explícitamente 7 suites de integración que fallan por no disponer de BD aislada (creación crowdfunding, lista OCPP, partners, badges/push y limpieza de transacciones); no se reactivó producción ni se crearon fixtures.
- [x] Generar y revisar la ficha de Edificio Sequoya con la página nueva: 11 páginas, comparación de texto de las 10 originales íntegra salvo footer, 6 cifras económicas originales conservadas, márgenes seguros y ninguna hoja vacía; verificador PASS sin warnings y revisión visual final.
- [x] Guardar checkpoint `064d957e`, rebasar únicamente el cambio validado sobre `ce7b8a3ba` con comparación de árbol idéntica y publicar sin force-push como `10685a791`. Railway: staging #7946591321 y producción #7946591344 `success`; `/api/health` de la aplicación HTTP 200. No se generaron fichas productivas para QA ni se escribieron datos comerciales.

## Ficha del Aliado — imágenes prémium del ecosistema (2026-11-20)

- [x] Diseñar una hoja editorial con cinco imágenes conceptuales, una por beneficio, manteniendo contenido y límites comerciales aprobados.
- [x] Generar cinco imágenes originales de 2496×1664, comprobarlas y publicarlas en almacenamiento externo al repositorio; las cinco URLs HTTPS devuelven HTTP 200 e imágenes válidas.
- [x] Integrar los recursos en paralelo con calidad JPEG 90, proporción íntegra 3:2 y fallback por beneficio. La ficha prémium conserva 11 páginas; las 10 páginas originales coinciden en texto salvo footer y permanecen las seis cifras económicas, fotos y mapa. Las interfaces están identificadas como conceptuales.
- [x] Validar 18 regresiones focales, TypeScript y build. QA sin BD: 271 suites / 2.573 pruebas aprobadas, 5 suites / 7 pruebas omitidas por guardia, con las mismas 7 suites de integración excluidas explícitamente por ausencia de BD aislada. PDF final 11 páginas / 2,56 MB, cinco imágenes más logo en la hoja, verificador PASS, márgenes y revisión visual correctos, ninguna página vacía. No se crearon fixtures o registros comerciales.
- [x] Guardar checkpoint `f092e685`, rebasar únicamente el cambio validado sobre `10685a791` con comparación de árbol idéntica y publicar sin force-push como `17541da5999c478a8f0318cec7bb77d7f8b6610a`. Railway: staging #7947489801 y producción #7947489818 `success`; `/api/health` de la aplicación HTTP 200. Generador actualizado sin escrituras de datos comerciales.

## Espacios — reparto económico persistente y canon del aliado (2026-11-20)
- [x] Añadir tres DECIMAL(5,2) nullable a space_submissions: ally_share_percent, investor_share_percent y evgreen_share_percent. Delta aislado generado con Drizzle y aplicado; no se aplicaron cambios ajenos ni se alteraron porcentajes de registros existentes. NULL hereda; 0 es explícito.
- [x] Resolver acuerdo Espacio > financialProjectionSnapshot.assumptions del proyecto > sugerencia EDS60/40 u otros70/30, con canon independiente. Soportar JSON objeto/texto; no inventar columnas de reparto en crowdfunding_projects. Validar tres campos juntos, dos decimales y suma inversionista+EVGreen100%.
- [x] Editor reutilizable en crear/editar/publicar/prospecto para admin/staff; conservar borrado completo, 0, punto/coma y texto transitorio. Fuente del acuerdo visible y restablecimiento sugerido explícito. Comercial publica por herencia sin cambiar porcentajes.
- [x] Guardar reparto y escenarios de inversión en transacción; recalcular ROI/payback con los porcentajes editados. Prospecto guarda antes de generar y no usa overrides efímeros desde UI; ficha aliado usa acuerdo persistido. No cambiar liquidaciones reales, reservas, pagos, transacciones o cargadores.
- [x] PDF aliado: bloque de canon, porcentaje, precio/costo efectivo red/solar, canon/kWh y fórmula mensual/anual. No exponer CAPEX ni reparto interno. Preservar tarjeta solar anual15,9% aprobada, visuales y privacidad. Manejo 0 sin barras ficticias.
- [x] QA: 275 suites / 2.635 pruebas PASS sin DATABASE_URL ni TEST_DATABASE_URL; 5 suites/7 pruebas omitidas por guardia y las mismas7 integraciones excluidas por ausencia de BD aislada. Primera ejecución: expectativa antigua del botón actualizada y fallo intermitente OCPP ajeno al alcance; pasó focal y suite final sin tocar ese módulo.
- [x] TypeScript y build PASS. Componente React real probado en390×844 y1024×1366: borrar/0/coma/punto/guardar/reabrir en memoria, sin desbordamiento y cero llamadas API. Modales tablet/galería preservados por regresiones. Sin prueba autenticada de escritura productiva ni fixtures persistidos; arnés temporal retirado.
- [x] Sequoya sólo lectura: hereda10% aliado y70/30 inversión/EVGreen; nuevos camposNULL, sin cambios comerciales. Nueva ficha11páginas: hoja7 con10%,950COP margen/kWh y95COP canon/kWh; importes3.990.000/7.980.000/9.165.600COP mensuales intactos; otras10páginas visualmente idénticas; cinco visuales y sin hojas vacías.
- [x] Publicado previamente: checkpoint1dc5a288, commit1f8a9be70dc950f067a5e9e99640e3c731684710, Railway staging#7953530678/producción#7953530696 success y healthHTTP200 (2026-11-20).

## Espacios — encabezado sin superposición y descarga de carta firmada (2026-11-25)
- [x] Confirmar fallo en el componente real con tRPC interceptado: 360/390px, header/estado cubrían Mover en pipeline y fallaba hit-test; tablet no. No se inició sesión ni se generaron registros de prueba.
- [x] Separar encabezado no contraíble y cuerpo con scroll propio; quitar sticky/márgenes negativos, mantener pantalla completa móvil, viewport tablet y máximo72rem escritorio. Cierre explícito accesible y safe areas.
- [x] Colocar Descargar carta firmada al inicio del detalle; descargar PDF conservado con permisos equivalentes al expediente. No regenerar, emitir, actualizar aceptación/firma, registrar eventos, enviar correo ni tocar acuerdos comerciales. Archivo ausente: aviso claro, sin sustituto automático.
- [x] Android: descarga Blob con nombre estable. iOS/Safari: reservar visor dentro del clic, antes de RPC, con guardado desde Compartir y mensaje accionable si está bloqueado; cancelar visor en error. Estado de descarga, bloqueo temporal y reintento.
- [x] Navegador con componente real 360×780,390×844,1024×1366,1440×1000: header estable, hit-tests de acciones visibles correctos, apertura/cierre de pipeline/editor sin guardar, cierre de detalle, descarga byte a byte idéntica y reintento; firma sin PDF visible/informada y carta no firmada sin descarga. Todas las API interceptadas, cero mutations reales. Capturas propias móvil/tablet revisadas.
- [x] 18 regresiones de interfaz/compatibilidad y 68 regresiones backend PASS con envDir vacío, setupFiles vacío y dotenv dirigido a /dev/null; cero credenciales de BD cargadas.
- [x] TypeScript, build y diff PASS. Suite segura:277 suites/2716 pruebas PASS;5 suites/7 pruebas omitidas por guardia y7 integraciones excluidas explícitamente por ausencia de BD aislada. envDir vacío/setup vacío/dotenv /dev/null; arnés temporal retirado, sin fixtures persistidos ni cambios ajenos.
- [x] Checkpoint274c1b5d y publicación sin force-push como fac4a5d2fe2d4661d2ee653b4908880bf51452ca, árbol idéntico al validado. Railway staging#8061172137 y producción#8061172092 success. Comprobación directa: API healthyHTTP200, HTML/adminSpacesHTTP200 con chunkSpaces-aqGP89Yd y los cuatro marcadores nuevos, descarga sin sesión401. Verificador automático agotó tiempo por respuestaCLI vacía; estados confirmados directamente por gh. No se descargó un expediente productivo autenticado ni se modificó una firma.

## Espacios — guardado de precarga solar y desbordamiento de ROI (2026-11-30)
- [x] Diagnóstico sólo lectura de SPE-2026-0128: columnas solares disponibles y valores de captura válidos; 104,47% es energía/consumo (0–1000), distinto de cobertura de ahorro94,32% (0–100). La ruta activa normaliza importes a COP enteros; los centavos no causan este fallo.
- [x] Causa reproducida: formulario reenvía reparto aunque no cambie; updateSpace trataba presencia como cambio, calculaba ROI con inversión registrada190COP y escribía99999,99 en crowdfunding_projects.estimatedRoiPercent DECIMAL(5,2), límite999,99. Espacios usaDECIMAL(7,2). No interpretar190 como190millones ni corregir registros comerciales automáticamente.
- [x] Comparar reparto efectivo del espacio/proyecto/sugerencia; materializar herencia sin recalcular. Normalizar is24Hours boolean/0/1 y no alterar metadatos financieros por valores reenviados iguales. Guardado sólo solar conserva ROI, payback y snapshot financiero del proyecto; herencia técnica no los sobreescribe.
- [x] Cambios reales de CAPEX, flujo, alcance solar de electrolinera o reparto recalculan una sola vez; espacio+snapshot+resúmenes del proyecto se actualizan en la misma transacción. Preservar escenario seleccionado. ROI fuera de precisión destino quedaNULL en resumen, con cálculo completo conservado en JSON y advertencia en editor; nunca inventar un ROI limitado artificialmente. Sin migración de columnas ni cambios del modelo solar/centavos.
- [x] Sustituir mensaje engañoso de Failed query por fallo de guardado/configuración/rango según evidencia. Causas SQL anidadas no exponen consulta, parámetros o datos personales; validaciones explícitas de campos se conservan.
- [x] RED/GREEN con mismo test sobre gitarchiveHEAD y árbol corregido: anterior11fallos/1PASS, corregido12PASS; ampliación final15regresiones solares (incluye formulario completo/ROI existentes/horarios),6errores seguros y22regresiones previas:43PASS. BD estricta sólo en memoria usando precisión real del schema y rollback de mock; cerofixtures persistidos, API externa o escrituras comerciales.
- [x] QA final:279suites/2737pruebasPASS;5suites/7pruebas omitidas por guardia y7integraciones excluidas explícitamente por falta de BD aislada. envDir/setup vacíos, dotenv/dev/null y DATABASE_URL/TEST_DATABASE_URL retiradas. TypeScript/build/diffPASS. Frontend sólo cambia mensajes/toast; conserva diseño responsive existente. No se guardó el expediente comercial para simular una prueba end-to-end.
- [x] Checkpointcb6da725, rebase exclusivamente del arreglo sobre main remoto con árbol idéntico al validado y push normal b7d7f2c1f9f39b25de26436c094bada366bf8771. Railway producción#8180219020/staging#8180219069 success; healthHTTP200 y bundleSpaces-B1W-C9dt contiene mensajes de guardado/inversión corregidos y conserva header/descarga de carta. updateSpace sin sesión401; cero escrituras comerciales. Verificador reparado al retirar coloresANSI de gh; resultadoPASS el2026-11-30T22:41:47Z.


## Espacios — expediente documental tras firma (2026-11-30)
- [x] Firma CAS y transacción única: firma, historia y solicitud/outbox se confirman juntas; doble aceptación no crea ni envía otra invitación. Intento de correo inmediatamente después del commit; fallo del proveedor no revierte firma. Se conserva PDF original y correo de constancia existente.
- [x] Portal público personal /factibilidad/:token, responsive mobile-first, selector natural/jurídica editable, consentimiento específico y carga individual persistente. Natural: cédula; jurídica: Cámara de Comercio y cédula representante. Ambos: tradición/libertad del predio y recibo de energía actualizado. PDF/JPEG/PNG, máximo10MiB por archivo; reemplazos conservan versiones.
- [x] Documentos AES256GCM en S3 existente, HKDF dominios separados/AAD/IV aleatorio y metadata de integridad; nunca URLs/key de identidad en RPC. Token aleatorio256bits separado de carta, hashlookup+cifrado90d. No analytics de rutas/referers personales, no redirección de login en portal y RPC públicos sólo POST. Claves estables necesarias; rotar exige migración/re-cifrado.
- [x] Panel dentro del detalle, exclusivamente admin/staff: progreso, descarga autorizada con validación bytes, aprobar/rechazar con observaciones, estado de correo y reenvío explícito con enlace alterno copiable. ENVIADO significa aceptado por proveedor, no entrega. Cartas antiguas no reciben correo retroactivo automático. Eliminar espacio bloquea token y cancela outbox huérfano sin destruir retención cifrada.
- [x] Outbox durable: payload cifrado congelado, claim SQL/lease5min, máximo5intentos dentro23h50m, idempotency keys estables por generación, lote20/concurrencia4. Callback /api/scheduled/space-feasibility-emails requiere isCron+taskUid y configuración porUID; cero timers nuevos. Registro Heartbeat pendiente de publicación verificada.
- [x] Resend real sólo tiene dominioevgreen.lat, DKIM/SPF de envío verificados; greenhproject.com no está habilitado. Nuevo remitente notificaciones@evgreen.lat, replyTo/copiaadmin@greenhproject.com. Prueba con destinatario oficialdelivered+...@resend.dev,sinbccreal: delivered; repetir request devolvió mismoID, sin duplicado. No correo a clientes o administrador durante QA.
- [x] S3 real: PDF sintético60B cifrado92B, recuperación byteidéntica, sin identidad real ni filaBD. Un objeto cifrado sintético sin referencia comercial permanece porque storage no ofrece borrado físico; no se crearon espacios/proyectos de prueba.
- [x] Migración0071 generada aislada y revisada: sólo3tablas nuevas+2índices; aplicada aDBUcUrociZeo4QVAHHN9vAuZ, sin alterar tablas/filas comerciales. Verificación ORM:0solicitudes/0documentos.
- [x] QA navegador componentes reales360/390/1024/1440:21comprobaciones, natural3/jurídica4, consentimiento,carga,PDFidéntico,envío,revisiónyexpiración;0overflow/0errores/0APIreales, arnés retirado. 12checks puros frontend. Focalfinal56PASS/6archivos, incluido nuevo guard espacio eliminado; suite segura285suites/2792PASS antes de última guardia backend, seguida por39tests módulo+56focalfinalPASS. 5suites/7tests omitidos por guardia y7integraciones excluidas por ausencia deBDaislada. TypeScript final/build/diffPASS.
- [ ] Publicar checkpoint/push normal, verificar Railway producción/staging+health+bundles+permisos, luego registrar y comprobar Heartbeat durable.
