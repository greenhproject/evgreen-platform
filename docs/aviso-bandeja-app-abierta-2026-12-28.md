# Aviso que se borraba de la bandeja con la app abierta (2026-12-28)

## Qué pasaba
Si llegaba una notificación con la app abierta, a veces desaparecía de la bandeja del sistema al instante. Dentro de EVGreen seguía apareciendo como no leída.

## Causa
Al llegar un aviso, `useNotifications.ts` pedía el conteo de no leídas con `unreadCount.fetch()`. Esa consulta usa la caché global de 30 s: si el último valor guardado era 0, `syncAppBadge(0)` ejecutaba `removeAllDeliveredNotifications()` y borraba el aviso recién llegado. La limpieza de la bandeja se había agregado en el PR #37.

## Corrección
- `fetchUnreadCount` consulta siempre el servidor (`staleTime: 0`).
- La llegada de un aviso (`onArrival`) nunca limpia la bandeja.
- La limpieza se mantiene al abrir la app sin avisos pendientes y al marcar todo como leído.

## Pruebas
Android 15 (emulador). En cada repetición: todo leído, app reabierta, envío de una notificación de prueba y lectura de la bandeja.

| App | El aviso queda en la bandeja |
|---|---|
| 1.5.2 publicada en Android | 0 de 5 |
| 1.5.2 con solo este cambio | 3 de 3 |
| Rama móvil con este cambio y Capacitor 8.7.2 | 5 de 5 |

En un iPhone 14 Pro (iOS 27.2.1) se vio el fallo y se confirmó la corrección, con la app abierta y con el teléfono bloqueado.

![Bandeja antes y después](evidencias/aviso-bandeja-app-abierta-2026-12-28.png)

**Sin probar:** un Android físico y equipos Huawei sin servicios de Google, que todavía no reciben estas notificaciones.

## Versiones
- **iOS:** incluido en la 1.5.2 (8), enviada a revisión el 2026-12-28.
- **Android y Huawei:** no está en la 1.5.2 publicada; irá en la siguiente versión.
