/**
 * Notificaciones Push nativas para iOS y Android. Reporta al backend la
 * recepción y apertura sólo cuando la app realmente observa dichos eventos.
 */
import { isCapacitorNative, isAndroidNative } from "@/const";

const ANDROID_CHANNEL_ID = "evgreen_notifications";

const NOTIFICATION_TYPE_ROUTES: Record<string, string> = {
  test: "/settings/notifications",
  charging_complete: "/charging-monitor",
  charging_started: "/charging-monitor",
  charging_error: "/charging-monitor",
  overstay_alert: "/overstay",
  low_balance: "/wallet",
  payment_received: "/wallet",
  payment_failed: "/wallet",
  reservation_reminder: "/reservations",
  reservation_confirmed: "/reservations",
  station_available: "/map",
  system_alert: "/settings/notifications",
  general: "/",
};

function getRouteForNotification(data: Record<string, any> | undefined): string {
  if (!data) return "/";
  const explicit = data.clickAction || data.url || data.actionUrl;
  if (typeof explicit === "string" && explicit.startsWith("/")) return explicit;
  return NOTIFICATION_TYPE_ROUTES[data.type || "general"] || "/";
}

interface InitNativePushOptions {
  onToken: (token: string) => void | Promise<void>;
  onForegroundNotification: (title: string, body: string) => void;
  onNotificationTap: (path: string) => void;
  onDeliveryEvent: (deliveryId: string, event: "RECEIVED" | "OPENED") => void | Promise<void>;
}

function reportDeliveryEvent(
  data: Record<string, any> | undefined,
  event: "RECEIVED" | "OPENED",
  options: InitNativePushOptions,
) {
  const deliveryId = data?.deliveryId;
  if (typeof deliveryId !== "string" || deliveryId.length < 10) return;
  void Promise.resolve(options.onDeliveryEvent(deliveryId, event)).catch((error) => {
    console.warn("[NativePush] No se pudo confirmar el estado Push:", error);
  });
}

export type NativePushResult = "granted" | "denied" | "unavailable";

/**
 * Solicita permisos, registra el token FCM y engancha listeners nativos.
 * Distingue por qué no quedó operativo: "denied" es una decisión del usuario
 * (puede revertirla en ajustes del sistema); "unavailable" es una limitación
 * del dispositivo (p. ej. sin Google Play Services/APNs) que el usuario no
 * puede resolver — el llamador no debe tratar ambos casos como el mismo
 * "error". El resultado "granted" exige permiso + token real: un permiso
 * concedido sin token no se anuncia como Push operativo.
 */
export async function initNativePush(options: InitNativePushOptions): Promise<NativePushResult> {
  if (!isCapacitorNative()) return "unavailable";

  try {
    const { FirebaseMessaging } = await import("@capacitor-firebase/messaging");

    if (isAndroidNative()) {
      try {
        await FirebaseMessaging.createChannel({
          id: ANDROID_CHANNEL_ID,
          name: "EVGreen",
          description: "Notificaciones de carga, saldo y estaciones",
          importance: 4,
          visibility: 1,
          vibration: true,
        });
      } catch (error) {
        console.warn("[NativePush] No se pudo crear el canal de Android:", error);
      }
    }

    const current = await FirebaseMessaging.checkPermissions();
    let granted = current.receive === "granted";
    if (!granted && current.receive !== "denied") {
      const requested = await FirebaseMessaging.requestPermissions();
      granted = requested.receive === "granted";
    }
    if (!granted) return "denied";

    if (isAndroidNative()) {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      await LocalNotifications.requestPermissions().catch(() => undefined);
      await LocalNotifications.removeAllListeners();
      LocalNotifications.addListener("localNotificationActionPerformed", (event) => {
        const data = event.notification.extra as Record<string, any> | undefined;
        reportDeliveryEvent(data, "OPENED", options);
        options.onNotificationTap(getRouteForNotification(data));
      });
    }

    await FirebaseMessaging.removeAllListeners();
    FirebaseMessaging.addListener("tokenReceived", (event) => {
      void Promise.resolve(options.onToken(event.token)).catch((error) => {
        console.warn("[NativePush] No se pudo sincronizar el token renovado:", error);
      });
    });

    FirebaseMessaging.addListener("notificationReceived", (event) => {
      const data = event.notification.data as Record<string, any> | undefined;
      const title = event.notification.title || "EVGreen";
      const body = event.notification.body || "";
      reportDeliveryEvent(data, "RECEIVED", options);
      options.onForegroundNotification(title, body);

      // Android puede entregar mensajes data directamente al listener cuando
      // la app está visible. Publicamos una local para garantizar bandeja y
      // sonido; en background una notificación FCM la muestra el sistema.
      if (isAndroidNative()) {
        import("@capacitor/local-notifications").then(({ LocalNotifications }) => {
          LocalNotifications.schedule({
            notifications: [{
              id: Date.now() % 2147483647,
              title,
              body,
              channelId: ANDROID_CHANNEL_ID,
              extra: data,
              isExactNotification: false,
            }],
          }).catch((error) => console.warn("[NativePush] No se pudo publicar la notificación local:", error));
        });
      }
    });

    FirebaseMessaging.addListener("notificationActionPerformed", (event) => {
      const data = event.notification.data as Record<string, any> | undefined;
      reportDeliveryEvent(data, "OPENED", options);
      options.onNotificationTap(getRouteForNotification(data));
    });

    try {
      const { token } = await FirebaseMessaging.getToken();
      await options.onToken(token);
      return "granted";
    } catch (error) {
      console.error("[NativePush] Error obteniendo el token FCM:", error);
      return "unavailable";
    }
  } catch (error) {
    console.warn("[NativePush] Push nativo no disponible en este dispositivo (¿sin Google Play Services/APNs?):", error);
    return "unavailable";
  }
}

/**
 * Sincroniza el badge numérico del ícono de la app con un conteo real de no
 * leídas (solo iOS lo muestra de forma nativa vía APNs; en Android el plugin
 * lo simula si el launcher lo soporta — en Huawei sin GMS no se limpia solo
 * al abrir la app, hay que llamarlo explícitamente, que es justo lo que esta
 * función hace en cada punto relevante).
 *
 * Antes esta función solo limpiaba a 0 sin importar cuántas notificaciones
 * seguían sin leer — si el usuario tenía 5 sin leer y abría la app habiendo
 * visto solo 1, el badge se iba a 0 igual, aunque técnicamente 4 seguían
 * pendientes. Ahora refleja el conteo real que se le pase, para que el
 * número siempre represente lo que de verdad falta por leer.
 */
export async function syncAppBadge(
  count: number,
  { onArrival = false }: { onArrival?: boolean } = {},
): Promise<void> {
  if (!isCapacitorNative()) return;
  // Con la app abierta, un aviso que acaba de llegar nunca debe vaciar la
  // bandeja: en iOS llevar el badge a 0 y limpiar los entregados lo borraría
  // en el mismo instante. Pasa con avisos que no crean registro interno (el
  // conteo real sigue en 0). La limpieza queda para abrir la app o leerlos.
  if (onArrival && count <= 0) return;
  try {
    const { Badge } = await import("@capawesome/capacitor-badge");
    await Badge.set({ count: Math.max(0, count) });
  } catch (error) {
    console.warn("[NativePush] No se pudo sincronizar el badge del ícono:", error);
  }

  // Apple nunca avisa a la app cuando el usuario limpia la bandeja de avisos
  // del sistema (confirmado: no existe ese evento, ni siquiera para apps
  // grandes) — por eso no se puede sincronizar en ese sentido. Lo que sí se
  // puede hacer, y es lo que recomiendan los proveedores de push serios
  // (OneSignal, Braze) por defecto, es el sentido contrario: cuando aquí
  // adentro ya no queda nada sin leer, los avisos que sigan colgados en esa
  // bandeja ya son viejos de verdad, así que se limpian para que no se
  // acumulen mostrando algo que el usuario ya vio en la app.
  if (count <= 0) {
    try {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      await LocalNotifications.removeAllDeliveredNotifications();
    } catch (error) {
      console.warn("[NativePush] No se pudo limpiar la bandeja de notificaciones del sistema:", error);
    }
  }
}

/**
 * Conteo real de no leídas, sin pasar por la caché de 30 s de la app: un 0
 * guardado antes de que llegara el aviso haría limpiar la bandeja.
 */
export async function fetchUnreadCount(utils: {
  notifications: {
    unreadCount: { fetch: (input?: undefined, opts?: { staleTime?: number }) => Promise<{ count: number }> };
  };
}): Promise<number> {
  const { count } = await utils.notifications.unreadCount.fetch(undefined, { staleTime: 0 });
  return count;
}

/** @deprecated usar syncAppBadge(0) — se mantiene por compatibilidad temporal. */
export async function clearAppBadge(): Promise<void> {
  return syncAppBadge(0);
}

export async function unregisterNativePush(): Promise<void> {
  if (!isCapacitorNative()) return;
  try {
    const { FirebaseMessaging } = await import("@capacitor-firebase/messaging");
    await FirebaseMessaging.deleteToken().catch(() => undefined);
    await FirebaseMessaging.removeAllListeners();
    if (isAndroidNative()) {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      await LocalNotifications.removeAllListeners();
    }
  } catch (error) {
    console.warn("[NativePush] No se pudo desregistrar Push nativo:", error);
  }
}
