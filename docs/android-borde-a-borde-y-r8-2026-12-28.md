# Android: borde a borde y R8 (28-dic-2026)

Atiende las recomendaciones de Google Play sobre la 1.5.2 (33). Solo afecta la app Android.

| | 1.5.2 (33) | Con el ajuste |
|---|---|---|
| Código compilado (DEX) | 10,10 MB | 1,43 MB |
| Llamadas y ajustes obsoletos de borde a borde en el paquete | 16 | 0 |
| Hora y batería en Android 15 | oscuras sobre fondo oscuro | claras, sobre el mismo degradado del encabezado |
| Mapa | hora mezclada con los controles de Google | franja con el degradado del encabezado |
| Alto del encabezado (Billetera, Android 15) | 105,8 px | 105,8 px (sin cambio) |

![Antes y después](evidencias/android-borde-a-borde-2026-12-28.png)

## Qué cambia
- `android/app/build.gradle`: R8 y reducción de recursos en release. El AAB incluye el `mapping.txt`.
- **El diseño del encabezado de agosto (`8370d99f`) no se toca**: el degradado sigue pasando por detrás de la hora. Solo cambia el color de los íconos (`SystemBars`, en `main.tsx`).
- `Map.tsx`: franja detrás de la hora, porque el mapa es claro. Mide 0 en iOS y en Android 14 o anterior.
- `MainActivity`: fondo verde para la franja que deja Capacitor con un WebView anterior al 140.
- `capacitor.config.ts`: `@capacitor/status-bar` deja de incluirse en Android; iOS lo conserva. **Al instalar un plugin nativo hay que agregarlo a `includePlugins`**; lo vigila `server/push/android-release-config.test.ts`.

## Probado (emulador, compilación release con R8, cuenta QA)
- Android 15: inicio de sesión, mapa, billetera, QR con cámara, historial, perfil, ajustes, teclado, token FCM, push real con la app en segundo plano.
- Android 17: inicio de sesión y encabezados.
- Android 11 (con el primer ajuste; ese código no cambió): inicio de sesión y color de la barra.

## Pendiente
- En iPhone la hora también sale oscura sobre verde (`Style.Light` en `main.tsx`). Ya ocurre en la versión publicada; se corrige aparte.
- Teléfono físico, Huawei sin servicios de Google y pago real.
- La recomendación "borde a borde para todos los usuarios" puede seguir: pide `enableEdgeToEdge()`, que en androidx.activity 1.13.0 aún contiene las llamadas obsoletas. Confirmar en prueba interna.
- Con un WebView antiguo (visto en la versión 91) la app se muestra sin estilos. Ya ocurre en la 1.5.2.
