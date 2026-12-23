import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), get: vi.fn(), searchOwners: vi.fn(), reassign: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.getDb }));
vi.mock("./ownership-service", () => ({
  withStationOwnershipService: (run: (service: typeof mocks) => unknown) => run(mocks),
}));
import { stationOwnershipRouter } from "./ownership-router";

const context = (role: string | null, isActive = 1) => ({
  user: role ? { id: 1, role, isActive } : null, req: { headers: {} }, res: {},
}) as TrpcContext;
const input = { stationId: 8, expectedOwnerId: 1, newOwnerId: 2, reason: "Cambio de titular", requestId: "a3231bdf-dc64-4fdc-97d0-fd8c30fb68a0", confirmed: true as const };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({ ownerId: 1 });
  mocks.searchOwners.mockResolvedValue([{ id: 2, name: "Nuevo propietario" }]);
  mocks.reassign.mockResolvedValue({ changed: true, ownerId: 2, effectiveAt: "2026-12-23T12:00:00.000Z" });
});

describe("propiedad de estaciones: permisos y contrato", () => {
  it("permite al admin consultar y buscar por texto", async () => {
    const caller = stationOwnershipRouter.createCaller(context("admin"));
    await caller.get({ stationId: 8 });
    await caller.searchOwners({ stationId: 8, query: "  Nuevo  " });
    expect(mocks.get).toHaveBeenCalledWith(8);
    expect(mocks.searchOwners).toHaveBeenCalledWith(8, "Nuevo");
  });
  it.each([null, "staff", "investor", "technician", "engineer", "user", "host", "comercial", "advertiser"])("rechaza %s incluso en consulta y búsqueda", async role => {
    const caller = stationOwnershipRouter.createCaller(context(role));
    await expect(caller.get({ stationId: 8 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.searchOwners({ stationId: 8, query: "Nuevo" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.reassign(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.reassign).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("rechaza la cuenta admin inactiva", async () => {
    await expect(stationOwnershipRouter.createCaller(context("admin", 0)).reassign(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("pasa el actor de la sesión y normaliza el motivo", async () => {
    await stationOwnershipRouter.createCaller(context("admin")).reassign({ ...input, reason: "  Cambio de titular  " });
    expect(mocks.reassign).toHaveBeenCalledWith(input, 1);
  });
  it.each([
    { confirmed: false }, { confirmed: undefined }, { reason: "   " }, { reason: "a".repeat(501) },
    { stationId: 0 }, { newOwnerId: -2 }, { expectedOwnerId: 1.5 }, { requestId: "not-a-uuid" },
    { changedBy: 999 }, { organizationId: 999 }, { transactionIdCutoff: 10000 },
  ])("rechaza payload incompleto o campos controlados por servidor %j", async override => {
    await expect(stationOwnershipRouter.createCaller(context("admin")).reassign({ ...input, ...override } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.reassign).not.toHaveBeenCalled();
  });
  it.each(["", "a", "a".repeat(101)])("no permite descargar usuarios con búsqueda inválida", async query => {
    await expect(stationOwnershipRouter.createCaller(context("admin")).searchOwners({ stationId: 8, query })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.searchOwners).not.toHaveBeenCalled();
  });
});
