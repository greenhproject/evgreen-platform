import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import * as db from "./db";
import type { TrpcContext } from "./_core/context";

const siemSnapshot = vi.hoisted(() => ({ stage: vi.fn() }));

vi.mock("./ocpi/ocpi-station-snapshot", () => ({
  stageSiemLocationSnapshot: siemSnapshot.stage,
}));

// Mock all database functions used in routers
vi.mock("./db", async (importOriginal) => {
  const actual = await importOriginal() as Record<string, unknown>;
  return {
    ...actual,
    getDb: vi.fn().mockResolvedValue(null),
    getAllChargingStations: vi.fn().mockResolvedValue([]),
    getEvgreenNetworkStations: vi.fn().mockResolvedValue([]),
    getEvgreenNetworkStationsNearLocation: vi.fn().mockResolvedValue([]),
    getChargingStationById: vi.fn().mockResolvedValue(null),
    updateChargingStation: vi.fn().mockResolvedValue(undefined),
    getNearbyStations: vi.fn().mockResolvedValue([]),
    getUserTransactions: vi.fn().mockResolvedValue([]),
    getTransactionById: vi.fn().mockResolvedValue(null),
    getUserReservations: vi.fn().mockResolvedValue([]),
    getWalletByUserId: vi.fn().mockResolvedValue({ id: 1, userId: 1, balance: "0", currency: "COP" }),
    getWalletTransactions: vi.fn().mockResolvedValue([]),
    getMaintenanceTickets: vi.fn().mockResolvedValue([]),
    getAllUsers: vi.fn().mockResolvedValue([]),
    getAllTariffs: vi.fn().mockResolvedValue([]),
    getActiveBanners: vi.fn().mockResolvedValue([]),
    getOcppLogs: vi.fn().mockResolvedValue([]),
    getMeterValues: vi.fn().mockResolvedValue([]),
    createWallet: vi.fn().mockResolvedValue({ id: 1 }),
    // Mocks necesarios para stations.listOwned (inversionista)
    getInvestorAllStations: vi.fn().mockResolvedValue([]),
    getActiveTariffByStationId: vi.fn().mockResolvedValue(null),
    getEvsesByStationId: vi.fn().mockResolvedValue([]),
    getEffectiveStationPrice: vi.fn().mockResolvedValue({
      pricePerKwh: 1200,
      connectionFee: '2000',
      overstayPenaltyPerMin: '500',
    }),
    getAllEvsesForStations: vi.fn().mockResolvedValue(new Map()),
    getTransactionsByUserId: vi.fn().mockResolvedValue([]),
  };
});

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createMockContext(role: "user" | "admin" | "investor" | "technician" = "user"): TrpcContext {
  const user: AuthenticatedUser = {
    id: 1,
    openId: "test-user-123",
    email: "test@example.com",
    name: "Test User",
    loginMethod: "manus",
    role: role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
  };
}

function createAnonymousContext(): TrpcContext {
  return {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
  };
}

describe("auth router", () => {
  describe("me", () => {
    it("returns null for anonymous user", async () => {
      const ctx = createAnonymousContext();
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.me();

      expect(result).toBeNull();
    });

    it("returns user data for authenticated user", async () => {
      const ctx = createMockContext("user");
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.me();

      expect(result).toBeDefined();
      expect(result?.email).toBe("test@example.com");
      expect(result?.role).toBe("user");
    });
  });

  describe("logout", () => {
    it("clears session cookie and returns success", async () => {
      const ctx = createMockContext("user");
      const caller = appRouter.createCaller(ctx);

      const result = await caller.auth.logout();

      expect(result).toEqual({ success: true });
      expect(ctx.res.clearCookie).toHaveBeenCalled();
    });
  });
});

describe("stations router", () => {
  describe("listAll", () => {
    it("returns empty array when no stations exist", async () => {
      const ctx = createMockContext("admin");
      const caller = appRouter.createCaller(ctx);

      const result = await caller.stations.listAll();

      expect(result).toEqual([]);
    });

    it("requires admin role", async () => {
      const ctx = createMockContext("user");
      const caller = appRouter.createCaller(ctx);

      await expect(caller.stations.listAll()).rejects.toThrow();
    });
  });

  describe("listOwned", () => {
    it("returns empty array for investor with no stations", async () => {
      const ctx = createMockContext("investor");
      const caller = appRouter.createCaller(ctx);

      const result = await caller.stations.listOwned();

      expect(result).toEqual([]);
    });

    it("requires investor role", async () => {
      const ctx = createMockContext("user");
      const caller = appRouter.createCaller(ctx);

      await expect(caller.stations.listOwned()).rejects.toThrow();
    });
  });

  describe("listPublic", () => {
    it("returns empty array when no stations exist", async () => {
      const ctx = createAnonymousContext();
      const caller = appRouter.createCaller(ctx);

      const result = await caller.stations.listPublic();

      expect(result).toEqual([]);
    });

    it("is accessible without authentication", async () => {
      const ctx = createAnonymousContext();
      const caller = appRouter.createCaller(ctx);

      const result = await caller.stations.listPublic();

      expect(Array.isArray(result)).toBe(true);
    });
  });

  describe("edición: booleanos y clientes heredados", () => {
    beforeEach(() => {
      vi.mocked(db.updateChargingStation).mockClear();
      vi.mocked(db.getChargingStationById).mockClear();
      vi.mocked(db.getChargingStationById).mockResolvedValue({ id: 88, ownerId: 1, isPublic: 1 } as any);
      siemSnapshot.stage.mockClear();
      siemSnapshot.stage.mockResolvedValue({ staged: true, externalRequest: false });
    });

    it.each([[1, 1, true, true], [0, 0, false, false], [0, 1, false, true], [1, 0, true, false], [true, false, true, false]])("guarda isActive=%s/isPublic=%s como booleanos", async (active, publicFlag, expectedActive, expectedPublic) => {
      const caller = appRouter.createCaller(createMockContext("admin"));
      await expect(caller.stations.update({ id: 88, data: { isActive: active, isPublic: publicFlag, name: "Nombre editado", operatingHours: { monday: { open: "00:00", close: "23:59" } }, occupancyRatePerMinute: 0 } } as any)).resolves.toEqual({ success: true });
      expect(db.updateChargingStation).toHaveBeenCalledWith(88, expect.objectContaining({ isActive: expectedActive, isPublic: expectedPublic, name: "Nombre editado", occupancyRatePerMinute: 0, operatingHours: { monday: { open: "00:00", close: "23:59" } } }));
      expect(siemSnapshot.stage).toHaveBeenCalledWith(88);
    });

    it.each(["false", "true", "0", "1", 2, -1, null, {}, []])("rechaza el indicador inválido %j antes de leer o escribir", async value => {
      const caller = appRouter.createCaller(createMockContext("admin"));
      for (const field of ["isActive", "isPublic", "siemReportingEnabled"]) {
        await expect(caller.stations.update({ id: 88, data: { [field]: value } } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      expect(db.getChargingStationById).not.toHaveBeenCalled();
      expect(db.updateChargingStation).not.toHaveBeenCalled();
    });

    it("no añade flags ausentes ni permite a un usuario ajeno editar", async () => {
      const admin = appRouter.createCaller(createMockContext("admin"));
      await admin.stations.update({ id: 88, data: { city: "Bogotá" } });
      expect(db.updateChargingStation).toHaveBeenCalledWith(88, { city: "Bogotá" });
      vi.mocked(db.updateChargingStation).mockClear();
      vi.mocked(db.getChargingStationById).mockResolvedValue({ id: 88, ownerId: 99, isPublic: 1 } as any);
      await expect(appRouter.createCaller(createMockContext("user")).stations.update({ id: 88, data: { isActive: 1 } } as any)).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(db.updateChargingStation).not.toHaveBeenCalled();
    });

    it("normaliza SIEM numérico sin relajar sus permisos y desactiva SIEM al hacer privada", async () => {
      const admin = appRouter.createCaller(createMockContext("admin"));
      await admin.stations.update({ id: 88, data: { isPublic: 1, siemReportingEnabled: 1 } } as any);
      expect(db.updateChargingStation).toHaveBeenLastCalledWith(88, { isPublic: true, siemReportingEnabled: true });
      await admin.stations.update({ id: 88, data: { isPublic: 0, siemReportingEnabled: 1 } } as any);
      expect(db.updateChargingStation).toHaveBeenLastCalledWith(88, { isPublic: false, siemReportingEnabled: false });
      vi.mocked(db.updateChargingStation).mockClear();
      await expect(appRouter.createCaller(createMockContext("technician")).stations.update({ id: 88, data: { siemReportingEnabled: 1 } } as any)).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(db.updateChargingStation).not.toHaveBeenCalled();
    });
  });

  describe("configuración SIEM", () => {
    const station = { id: 88, ownerId: 1, isPublic: 1 };

    beforeEach(() => {
      vi.mocked(db.getChargingStationById).mockResolvedValue(station as any);
      vi.mocked(db.updateChargingStation).mockResolvedValue(undefined as any);
      siemSnapshot.stage.mockResolvedValue({ staged: true, externalRequest: false });
    });

    it("impide que el propietario no administrativo habilite el reporte SIEM", async () => {
      const caller = appRouter.createCaller(createMockContext("user"));
      await expect(caller.stations.update({ id: station.id, data: { siemReportingEnabled: true } })).rejects.toThrow("Solo administración puede habilitar el reporte regulatorio SIEM.");
      expect(db.updateChargingStation).not.toHaveBeenCalled();
    });

    it("permite a administración habilitar SIEM y lo desactiva al volver privada la estación", async () => {
      const caller = appRouter.createCaller(createMockContext("admin"));
      await expect(caller.stations.update({ id: station.id, data: { siemReportingEnabled: true } })).resolves.toEqual({ success: true });
      expect(db.updateChargingStation).toHaveBeenLastCalledWith(station.id, expect.objectContaining({ siemReportingEnabled: true }));

      await expect(caller.stations.update({ id: station.id, data: { isPublic: false } })).resolves.toEqual({ success: true });
      expect(db.updateChargingStation).toHaveBeenLastCalledWith(station.id, expect.objectContaining({ isPublic: false, siemReportingEnabled: false }));
    });

    it("prepara el snapshot SIEM solo después de persistir una edición autorizada", async () => {
      const caller = appRouter.createCaller(createMockContext("admin"));
      await expect(caller.stations.update({ id: station.id, data: { city: "Medellín" } })).resolves.toEqual({ success: true });

      expect(db.updateChargingStation).toHaveBeenCalledWith(station.id, expect.objectContaining({ city: "Medellín" }));
      expect(siemSnapshot.stage).toHaveBeenCalledWith(station.id);
    });
  });
});

describe("wallet router", () => {
  describe("getMyWallet", () => {
    it("requires authentication", async () => {
      const ctx = createAnonymousContext();
      const caller = appRouter.createCaller(ctx);

      await expect(caller.wallet.getMyWallet()).rejects.toThrow();
    });

    it("returns wallet for authenticated user", async () => {
      const ctx = createMockContext("user");
      const caller = appRouter.createCaller(ctx);

      const result = await caller.wallet.getMyWallet();

      // Should return null or wallet object
      expect(result === null || typeof result === "object").toBe(true);
    });
  });
});

describe("transactions router", () => {
  describe("myTransactions", () => {
    it("requires authentication", async () => {
      const ctx = createAnonymousContext();
      const caller = appRouter.createCaller(ctx);

      await expect(caller.transactions.myTransactions()).rejects.toThrow();
    });

    it("returns transactions for authenticated user", async () => {
      const ctx = createMockContext("user");
      const caller = appRouter.createCaller(ctx);

      const result = await caller.transactions.myTransactions();

      expect(Array.isArray(result)).toBe(true);
    });
  });
});

describe("reservations router", () => {
  describe("myReservations", () => {
    it("requires authentication", async () => {
      const ctx = createAnonymousContext();
      const caller = appRouter.createCaller(ctx);

      await expect(caller.reservations.myReservations()).rejects.toThrow();
    });

    it("returns reservations for authenticated user", async () => {
      const ctx = createMockContext("user");
      const caller = appRouter.createCaller(ctx);

      const result = await caller.reservations.myReservations();

      expect(Array.isArray(result)).toBe(true);
    });
  });
});

describe("role-based access control", () => {
  it("admin can access admin procedures", async () => {
    const ctx = createMockContext("admin");
    const caller = appRouter.createCaller(ctx);

    // Should not throw
    await expect(caller.stations.listAll()).resolves.toBeDefined();
  });

  it("investor can access investor procedures", async () => {
    const ctx = createMockContext("investor");
    const caller = appRouter.createCaller(ctx);

    // Should not throw
    await expect(caller.stations.listOwned()).resolves.toBeDefined();
  });

  it("technician can access technician procedures", async () => {
    const ctx = createMockContext("technician");
    const caller = appRouter.createCaller(ctx);

    // Should not throw
    await expect(caller.maintenance.myTickets()).resolves.toBeDefined();
  });

  it("regular user cannot access admin procedures", async () => {
    const ctx = createMockContext("user");
    const caller = appRouter.createCaller(ctx);

    await expect(caller.stations.listAll()).rejects.toThrow();
  });
});
