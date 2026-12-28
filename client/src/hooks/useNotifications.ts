/**
 * Hook para manejar notificaciones push en el frontend
 * Usa Web Push nativo (VAPID) como método principal
 * con FCM como fallback si está configurado
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { isPushSupported } from "@/lib/firebase";
import { isCapacitorNative } from "@/const";
import { initNativePush, unregisterNativePush, syncAppBadge, fetchUnreadCount } from "@/lib/native-push";
import {
  requestNotificationPermission,
  onForegroundMessage,
  areNotificationsEnabled,
  getNotificationPermission,
  getWebPushSubscriptionData,
  getFCMToken,
  initializeFirebase,
  showLocalNotification,
} from "@/lib/firebase";
import { toast } from "sonner";

interface NotificationPreferences {
  chargingComplete: boolean;
  lowBalance: boolean;
  promotions: boolean;
}

// Caché local (no depende de red) de si el usuario ya activó push nativo.
// Permite registrar los listeners nativos de inmediato al arrancar la app,
// sin esperar la respuesta de getPreferences — evita el destello a la
// pantalla por defecto en arranques en frío antes de navegar a la correcta.
const NATIVE_PUSH_ENABLED_CACHE_KEY = "evgreen_native_push_enabled";

function readNativePushEnabledCache(): boolean {
  try {
    return localStorage.getItem(NATIVE_PUSH_ENABLED_CACHE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeNativePushEnabledCache(enabled: boolean) {
  try {
    if (enabled) {
      localStorage.setItem(NATIVE_PUSH_ENABLED_CACHE_KEY, "1");
    } else {
      localStorage.removeItem(NATIVE_PUSH_ENABLED_CACHE_KEY);
    }
  } catch {
    // localStorage no disponible: simplemente no se cachea, el flujo
    // basado en getPreferences sigue funcionando igual.
  }
}

export function useNotifications() {
  const { user, isAuthenticated } = useAuth();
  const [isSupported, setIsSupported] = useState(false);
  const [isEnabled, setIsEnabled] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermission | "unsupported">("default");
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Queries y mutations de tRPC
  const preferencesQuery = trpc.push.getPreferences.useQuery(undefined, {
    enabled: isAuthenticated,
  });
  const deliveryHealthQuery = trpc.push.getDeliveryHealth.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: isCapacitorNative() ? 15_000 : false,
  });

  const registerSubscriptionMutation = trpc.push.registerSubscription.useMutation();
  const registerTokenMutation = trpc.push.registerToken.useMutation();
  const unregisterTokenMutation = trpc.push.unregisterToken.useMutation();
  const updatePreferencesMutation = trpc.push.updatePreferences.useMutation();
  const sendTestMutation = trpc.push.sendTestNotification.useMutation();
  const acknowledgeDeliveryMutation = trpc.push.acknowledgeDelivery.useMutation();
  const nativeFcmTokenRef = useRef<string | null>(null);

  const registerNativeToken = useCallback(async (token: string) => {
    nativeFcmTokenRef.current = token;
    const platform = (window as any).Capacitor?.getPlatform?.();
    await registerTokenMutation.mutateAsync({
      fcmToken: token,
      platform: platform === "android" || platform === "ios" ? platform : "unknown",
      appVersion: import.meta.env.VITE_APP_VERSION || "native",
    });
  }, [registerTokenMutation]);

  const acknowledgeNativeDelivery = useCallback(async (deliveryId: string, event: "RECEIVED" | "OPENED") => {
    await acknowledgeDeliveryMutation.mutateAsync({ deliveryId, event });
  }, [acknowledgeDeliveryMutation]);

  // Inicializar estado
  useEffect(() => {
    const init = async () => {
      if (isCapacitorNative()) {
        // En nativo el soporte y el permiso se resuelven al activar (enableNotifications),
        // ya que Capacitor no expone el estado sin antes chequear/pedir permisos.
        setIsSupported(true);
        return;
      }

      const supported = isPushSupported();
      setIsSupported(supported);

      if (supported) {
        await initializeFirebase();
        const permission = getNotificationPermission();
        setPermissionStatus(permission);
        setIsEnabled(areNotificationsEnabled());
      } else {
        setPermissionStatus("unsupported");
      }
    };
    init();
  }, []);

  // Actualizar preferencias cuando se cargan
  useEffect(() => {
    if (preferencesQuery.data) {
      setPreferences({
        // @ts-ignore
        chargingComplete: preferencesQuery.data.chargingComplete,
        // @ts-ignore
        lowBalance: preferencesQuery.data.lowBalance,
        // @ts-ignore
        promotions: preferencesQuery.data.promotions,
      });
      setIsEnabled(preferencesQuery.data.pushEnabled);
    }
  }, [preferencesQuery.data]);

  // Re-registrar los listeners nativos al arrancar la app si el usuario ya
  // tenía las notificaciones activadas en una sesión anterior. Sin esto, tras
  // matar y reabrir la app (o abrirla desde cero al tocar una notificación),
  // no hay nada escuchando "notificationActionPerformed" y el tap no navega.
  const nativeAutoInitDone = useRef(false);
  const runNativeAutoInit = useCallback(() => {
    if (nativeAutoInitDone.current) return;
    nativeAutoInitDone.current = true;
    initNativePush({
      onToken: registerNativeToken,
      onForegroundNotification: (title, body) => {
        toast.info(title, { description: body, duration: 5000 });
        // El payload de este push trae su propio número de badge calculado
        // en el momento en que el servidor lo envió — si llegan varios push
        // seguidos (ej. varias pruebas rápidas desde Configuración), APNs no
        // garantiza que lleguen en el mismo orden en que se mandaron, así
        // que ese número puede quedar desincronizado del conteo real.
        // Mientras la app está en primer plano sí podemos corregirlo de
        // inmediato pidiendo el conteo real en vez de confiar en el que
        // trae el push.
        syncBadgeFromServerRef.current({ onArrival: true });
      },
      onNotificationTap: (path) => {
        window.dispatchEvent(new CustomEvent("evgreen:native-navigate", { detail: path }));
      },
      onDeliveryEvent: acknowledgeNativeDelivery,
    }).then((result) => {
      if (result === "granted") setIsEnabled(true);
      else writeNativePushEnabledCache(false);
    });
  }, [acknowledgeNativeDelivery, registerNativeToken]);

  // Camino rápido: caché local, no espera respuesta de red.
  useEffect(() => {
    if (!isCapacitorNative()) return;
    if (readNativePushEnabledCache()) runNativeAutoInit();
  }, [runNativeAutoInit]);

  // Respaldo: por si la caché local no existía o estaba desactualizada
  // (ej. primer login en este dispositivo, o se activó desde otro dispositivo).
  useEffect(() => {
    if (!isCapacitorNative()) return;
    if (!preferencesQuery.data?.pushEnabled) return;
    runNativeAutoInit();
  }, [preferencesQuery.data?.pushEnabled, runNativeAutoInit]);

  // Sincroniza el badge del ícono con el conteo REAL de no leídas al abrir o
  // reanudar la app — independiente de si el push está activado, porque
  // refleja notificaciones ya vistas en la app, no el estado del permiso de
  // push. Antes esto limpiaba a 0 sin más: si quedaban 4 sin leer el badge
  // igual se iba a 0 solo por abrir la app. Ahora consulta cuántas quedan de
  // verdad sin leer y deja el número exacto.
  const utils = trpc.useUtils();
  // Dos llamadas a syncBadgeFromServer casi seguidas (ej. marcar dos
  // notificaciones como leídas una justo después de la otra) no garantizan
  // que sus respuestas de red lleguen en el mismo orden en que se dispararon
  // — probado de verdad en simulador: marcar 2 de 3 como leídas en sucesión
  // rápida dejó el ícono en "2" en vez del real "1", porque la respuesta de
  // la primera llamada (que traía "2") llegó después que la de la segunda
  // (que ya traía el "1" correcto) y la sobreescribió. Este contador de
  // secuencia descarta cualquier respuesta que no sea la de la llamada más
  // reciente, sin importar en qué orden respondan.
  const syncBadgeSeq = useRef(0);
  const syncBadgeFromServer = useCallback(async (options?: { onArrival?: boolean }) => {
    if (!isAuthenticated) return;
    const seq = ++syncBadgeSeq.current;
    try {
      const count = await fetchUnreadCount(utils);
      if (seq !== syncBadgeSeq.current) return; // una llamada más nueva ya está en vuelo o ya resolvió
      await syncAppBadge(count, options);
    } catch (error) {
      console.warn("[Notifications] No se pudo sincronizar el badge:", error);
    }
  }, [isAuthenticated, utils]);

  // Siempre apunta a la versión más reciente de syncBadgeFromServer sin que
  // el efecto de abajo tenga que depender de ella directamente. syncBadgeFromServer
  // se recrea en cada render donde cambie `utils` (la identidad de trpc.useUtils()
  // no está garantizada estable) — usarla como dependencia del efecto lo
  // reejecutaba en cada uno de esos renders, lo que nunca le daba tiempo a la
  // promesa de registro del listener nativo (`CapApp.addListener(...).then(...)`)
  // a resolver antes de que el siguiente ciclo ya estuviera limpiando/reinscribiendo
  // todo de nuevo — en la práctica, el listener nunca quedaba registrado y el
  // ícono no se sincronizaba nunca (confirmado con instrumentación real: cero
  // invocaciones de syncBadgeFromServer en todo un ciclo de arranque+reanudación).
  const syncBadgeFromServerRef = useRef(syncBadgeFromServer);
  useEffect(() => {
    syncBadgeFromServerRef.current = syncBadgeFromServer;
  }, [syncBadgeFromServer]);

  useEffect(() => {
    if (!isCapacitorNative()) return;
    // Depende solo de isAuthenticated (booleano primitivo, estable) — no de
    // syncBadgeFromServer. En un arranque en frío la sesión tarda en
    // resolverse, así que el primer montaje casi siempre ocurre con
    // isAuthenticated=false; re-ejecutar este efecto cuando pasa a true
    // sincroniza de inmediato con la versión ya actualizada de la función
    // (vía el ref de arriba), sin reinscribir el listener en cada render.
    syncBadgeFromServerRef.current();
    let handle: { remove: () => Promise<void> } | null = null;
    import("@capacitor/app").then(({ App: CapApp }) => {
      CapApp.addListener("appStateChange", (state) => {
        if (state.isActive) syncBadgeFromServerRef.current();
      }).then((h) => { handle = h; });
    });
    return () => { handle?.remove(); };
  }, [isAuthenticated]);

  // Escuchar notificaciones en primer plano
  useEffect(() => {
    if (!isEnabled) return;

    const unsubscribe = onForegroundMessage((payload) => {
      toast.info(payload.title, {
        description: payload.body,
        duration: 5000,
      });
    });

    return unsubscribe;
  }, [isEnabled]);

  // Habilitar notificaciones - Web Push nativo primero, FCM como fallback
  const enableNotifications = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      console.log("[Push] Iniciando activación de notificaciones...");

      if (!isAuthenticated) {
        toast.error("Debes iniciar sesión para activar notificaciones");
        return;
      }

      // Rama nativa (Capacitor: iOS/Android) — usa el plugin de push nativo en vez de las APIs web
      if (isCapacitorNative()) {
        const nativeResult = await initNativePush({
          onToken: registerNativeToken,
          onForegroundNotification: (title, body) => {
            toast.info(title, { description: body, duration: 5000 });
            syncBadgeFromServerRef.current({ onArrival: true });
          },
          onNotificationTap: (path) => {
            window.dispatchEvent(new CustomEvent("evgreen:native-navigate", { detail: path }));
          },
          onDeliveryEvent: acknowledgeNativeDelivery,
        });

        if (nativeResult === "granted") {
          setPermissionStatus("granted");
          nativeAutoInitDone.current = true;
          writeNativePushEnabledCache(true);
          setIsEnabled(true);
          toast.success("Push activado y dispositivo registrado");
          preferencesQuery.refetch();
        } else if (nativeResult === "denied") {
          setPermissionStatus("denied");
          toast.error("Permiso de notificaciones denegado. Revisa la configuración de tu dispositivo.");
          setError("Permiso denegado");
        } else {
          // "unavailable": el dispositivo no puede recibir Push nativo (p. ej.
          // sin Google Play Services/APNs) — no es un error del usuario ni de
          // la app, así que se informa sin alarmar.
          setPermissionStatus("denied");
          toast.info("Este dispositivo no tiene Google Play Services o APNs disponible, así que no puede recibir notificaciones push nativas.");
        }
        return;
      }

      const granted = await requestNotificationPermission();
      setPermissionStatus(getNotificationPermission());

      if (!granted) {
        toast.error("Permiso de notificaciones denegado. Revisa la configuración de tu navegador.");
        setError("Permiso denegado");
        return;
      }

      console.log("[Push] Permiso concedido...");

      let registered = false;

      // 1. Intentar Web Push nativo (VAPID)
      try {
        console.log("[Push] Intentando Web Push nativo...");
        const subscriptionData = await getWebPushSubscriptionData();
        
        if (subscriptionData) {
          console.log("[Push] Suscripción obtenida, registrando en servidor...");
          await registerSubscriptionMutation.mutateAsync({
            subscription: subscriptionData,
          });
          registered = true;
          console.log("[Push] Registrado con Web Push nativo exitosamente");
        } else {
          console.warn("[Push] No se pudo obtener suscripción Web Push (subscriptionData es null)");
        }
      } catch (webPushError) {
        console.warn("[Push] Web Push nativo falló:", webPushError);
      }

      // 2. Fallback: FCM
      if (!registered) {
        try {
          console.log("[Push] Intentando FCM como fallback...");
          const token = await getFCMToken();
          if (token) {
            await registerTokenMutation.mutateAsync({ fcmToken: token });
            registered = true;
            console.log("[Push] Registrado con FCM");
          } else {
            console.warn("[Push] No se pudo obtener token FCM");
          }
        } catch (fcmError) {
          console.warn("[Push] FCM también falló:", fcmError);
        }
      }

      if (registered) {
        setIsEnabled(true);
        toast.success("Notificaciones push activadas correctamente");
        preferencesQuery.refetch();
      } else {
        // Intentar mostrar una notificación local como último recurso
        // para verificar que al menos las notificaciones del navegador funcionan
        const localShown = await showLocalNotification("EVGreen - Notificaciones", {
          body: "Las notificaciones locales están funcionando. La suscripción push se completará cuando el servidor esté disponible.",
          tag: "push-setup",
        });
        
        if (localShown) {
          toast.info("Notificaciones locales activadas. Las notificaciones push se sincronizarán pronto.");
          setIsEnabled(true);
        } else {
          toast.error("No se pudieron activar las notificaciones. Intenta de nuevo.");
          setError("Error al registrar suscripción");
        }
      }
    } catch (err) {
      console.error("Error enabling notifications:", err);
      toast.error("Error al activar notificaciones");
      setError("Error inesperado");
    } finally {
      setIsLoading(false);
    }
  }, [acknowledgeNativeDelivery, isAuthenticated, registerNativeToken, registerSubscriptionMutation, registerTokenMutation, preferencesQuery]);

  // Deshabilitar notificaciones
  const disableNotifications = useCallback(async () => {
    setIsLoading(true);
    try {
      if (isAuthenticated) {
        await unregisterTokenMutation.mutateAsync(nativeFcmTokenRef.current ? { fcmToken: nativeFcmTokenRef.current } : undefined);
      }
      await unregisterNativePush();
      nativeFcmTokenRef.current = null;
      writeNativePushEnabledCache(false);
      setIsEnabled(false);
      toast.success("Notificaciones desactivadas");
      preferencesQuery.refetch();
    } catch (err) {
      console.error("Error disabling notifications:", err);
      toast.error("Error al desactivar notificaciones");
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, unregisterTokenMutation, preferencesQuery]);

  // Actualizar preferencias
  const updatePreferences = useCallback(
    async (newPrefs: Partial<NotificationPreferences>) => {
      try {
        await updatePreferencesMutation.mutateAsync(newPrefs);
        setPreferences((prev) => (prev ? { ...prev, ...newPrefs } : null));
        toast.success("Preferencias actualizadas");
      } catch (err) {
        console.error("Error updating preferences:", err);
        toast.error("Error al actualizar preferencias");
      }
    },
    [updatePreferencesMutation]
  );

  // Enviar notificación de prueba
  const sendTestNotification = useCallback(async () => {
    try {
      const result = await sendTestMutation.mutateAsync();
      if (result.success) {
        toast.success(`Solicitud aceptada por el proveedor en ${result.acceptedCount}/${result.attempted} canal(es). La pantalla se actualizará cuando el dispositivo la reciba.`);
      } else {
        toast.error(result.error || "El proveedor Push no aceptó la prueba. Revisa el estado del dispositivo.");
      }
      await deliveryHealthQuery.refetch();
    } catch (err) {
      console.error("Error sending test notification:", err);
      toast.error("No fue posible solicitar la prueba Push");
    }
  }, [deliveryHealthQuery, sendTestMutation]);

  return {
    isSupported,
    isEnabled,
    isLoading,
    permissionStatus,
    preferences,
    deliveryHealth: deliveryHealthQuery.data,
    error,
    enableNotifications,
    disableNotifications,
    updatePreferences,
    sendTestNotification,
    syncBadgeFromServer,
  };
}

export default useNotifications;
