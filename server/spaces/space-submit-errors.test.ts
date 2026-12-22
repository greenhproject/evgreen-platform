import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import type { TrpcContext } from "../_core/context";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), settings: vi.fn(), put: vi.fn(), notify: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.getDb, getPlatformSettings: mocks.settings }));
vi.mock("../storage", () => ({ storagePut: mocks.put, storageGet: vi.fn() }));
vi.mock("../_core/notification", () => ({ notifyOwner: mocks.notify }));
import { spacesRouter } from "./spaces-router";

const PRIVATE = "PRIVATE_SQL_PARAMETER_SENTINEL";
const baseInput = {
  submitterName: "Persona sintética QA", submitterEmail: "nobody@example.invalid", submitterPhone: "3000000000",
  spaceName: "Predio sintético", spaceType: "gas_station" as const, address: "Dirección sintética 123", city: "Bogotá",
};
const context = () => ({ user: null, req: { headers: {}, socket: {} }, res: {} } as TrpcContext);
function memoryDb(failTable?: string, failure?: unknown) {
  const writes: string[] = [];
  const db: any = {
    select: () => ({ from: () => ({ where: async () => [] }) }),
    insert: (table: any) => ({ values: async () => {
      const name = getTableName(table);
      if (name === failTable) throw failure;
      writes.push(name);
      return [{ insertId: 1 }];
    } }),
    transaction: vi.fn(async (fn: (tx: any) => Promise<unknown>) => {
      const before = writes.length;
      try { return await fn(db); } catch (error) { writes.length = before; throw error; }
    }),
  };
  return { db, writes };
}
const sqlError = (code = "ER_BAD_FIELD_ERROR") => Object.assign(new Error(`Failed query: insert into space_submissions values (?)\nparams: ${PRIVATE}`), {
  cause: Object.assign(new Error(`Unknown column 'PRIVATE_COLUMN' ${PRIVATE}`), { code, errno: 1054, sql: PRIVATE }),
});
beforeEach(() => { vi.clearAllMocks(); mocks.notify.mockResolvedValue(true); });

async function publicFailure(input: any = baseInput) {
  return spacesRouter.createCaller(context()).submit(input).then(() => null, (error: unknown) => error as TRPCError);
}
function assertPrivateFailure(error: TRPCError | null) {
  expect(error).toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  expect(error?.message).toMatch(/Referencia: [a-f0-9]{12}\./);
  expect(error?.message).not.toMatch(/Failed query|insert into|params:|space_submissions|PRIVATE_|Unknown column/);
  expect(error?.cause).toBeUndefined();
}

describe("postulación pública: fallos de persistencia controlados", () => {
  it("guarda sin alterar la transacción de postulación y bitácora", async () => {
    const state = memoryDb(); mocks.getDb.mockResolvedValue(state.db);
    await expect(spacesRouter.createCaller(context()).submit(baseInput)).resolves.toMatchObject({ submissionId: 1 });
    expect(state.writes).toEqual(["space_submissions", "space_solar_scope_history"]);
    expect(mocks.put).not.toHaveBeenCalled();
  });
  it.each(["space_submissions", "space_solar_scope_history"])("oculta SQL y revierte la escritura si falla %s", async (table) => {
    const state = memoryDb(table, sqlError()); mocks.getDb.mockResolvedValue(state.db);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      assertPrivateFailure(await publicFailure());
      expect(state.writes).toEqual([]);
      expect(mocks.put).not.toHaveBeenCalled(); expect(mocks.notify).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith("[Spaces] Fallo al postular:", { reference: expect.stringMatching(/^[a-f0-9]{12}$/), databaseCode: "ER_BAD_FIELD_ERROR", errno: 1054 });
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/PRIVATE_|insert into|params:/);
    } finally { log.mockRestore(); }
  });
  it("sanea también un error SQL envuelto incorrectamente como BAD_REQUEST", async () => {
    const state = memoryDb("space_submissions", new TRPCError({ code: "BAD_REQUEST", message: `Failed query: ${PRIVATE}`, cause: sqlError() }));
    mocks.getDb.mockResolvedValue(state.db);
    assertPrivateFailure(await publicFailure());
  });
  it("oculta excepciones inesperadas sin causa SQL", async () => {
    mocks.getDb.mockRejectedValue(new Error(`${PRIVATE} database connection`));
    assertPrivateFailure(await publicFailure());
  });
  it("informa base no disponible sin exponer detalles y con referencia", async () => {
    mocks.getDb.mockResolvedValue(null);
    assertPrivateFailure(await publicFailure());
  });
  it("conserva BAD_REQUEST de campos antes de tocar la base", async () => {
    const error = await publicFailure({ ...baseInput, submitterEmail: "inválido" });
    expect(error).toMatchObject({ code: "BAD_REQUEST" }); expect(error?.message).toContain("Email inválido");
    expect(error?.message).not.toContain("Referencia:"); expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it.each(["params:", "Failed query", "SQLSTATE"])("conserva Zod BAD_REQUEST si un enum inválido contiene %s", async (spaceType) => {
    const error = await publicFailure({ ...baseInput, spaceType });
    expect(error).toMatchObject({ code: "BAD_REQUEST" });
    expect(error?.message).not.toContain("Referencia:"); expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("oculta una excepción inesperada con espacios", async () => {
    mocks.getDb.mockRejectedValue(new Error(` ${PRIVATE} `));
    assertPrivateFailure(await publicFailure());
  });
  it("conserva FORBIDDEN de configuración de reparto sin tocar la base", async () => {
    const error = await publicFailure({ ...baseInput, allySharePercent: 10, investorSharePercent: 60, evgreenSharePercent: 40 });
    expect(error).toMatchObject({ code: "FORBIDDEN" }); expect(error?.message).toContain("administración");
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});
