import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { createTRPCQueryUtils } from "@trpc/react-query";
import { createTRPCClient, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";

const badgeSet = vi.hoisted(() => vi.fn(async () => undefined));
const clearTray = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@/const", () => ({ isCapacitorNative: () => true, isAndroidNative: () => false }));
vi.mock("@capawesome/capacitor-badge", () => ({ Badge: { set: badgeSet } }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: { removeAllDeliveredNotifications: clearTray },
}));

import { fetchUnreadCount, syncAppBadge } from "../../client/src/lib/native-push";

/** Utilidades reales de tRPC con la misma caché de 30 s que usa la app. */
function appUtils(server: { unread: number }) {
  const link: TRPCLink<any> = () => () =>
    observable((observer) => {
      observer.next({ result: { type: "data", data: { count: server.unread } } } as any);
      observer.complete();
    });
  return createTRPCQueryUtils<any>({
    queryClient: new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } }),
    client: createTRPCClient<any>({ links: [link] }),
  }) as any;
}

describe("bandeja del sistema al llegar un aviso con la app abierta", () => {
  beforeEach(() => {
    badgeSet.mockClear();
    clearTray.mockClear();
  });

  it("no usa el 0 guardado antes de que llegara el aviso", async () => {
    const server = { unread: 0 };
    const utils = appUtils(server);
    await utils.notifications.unreadCount.fetch();

    server.unread = 1;
    const count = await fetchUnreadCount(utils);
    await syncAppBadge(count, { onArrival: true });

    expect(count).toBe(1);
    expect(badgeSet).toHaveBeenCalledWith({ count: 1 });
    expect(clearTray).not.toHaveBeenCalled();
  });

  it("un aviso sin registro interno (conteo real 0) tampoco se borra al llegar", async () => {
    await syncAppBadge(0, { onArrival: true });
    expect(badgeSet).not.toHaveBeenCalled();
    expect(clearTray).not.toHaveBeenCalled();
  });

  it("al abrir la app o marcar todo como leído sí limpia la bandeja", async () => {
    await syncAppBadge(0);
    expect(badgeSet).toHaveBeenCalledWith({ count: 0 });
    expect(clearTray).toHaveBeenCalledTimes(1);
  });
});
