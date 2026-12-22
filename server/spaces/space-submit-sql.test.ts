import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { eq } from "drizzle-orm";
import { spaceSubmissions, spaceSolarScopeHistory } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), settings: vi.fn(), notify: vi.fn(), put: vi.fn() }));
vi.mock("../db", () => ({ getDb: mocks.getDb, getPlatformSettings: mocks.settings }));
vi.mock("../storage", () => ({ storagePut: mocks.put, storageGet: vi.fn() }));
vi.mock("../_core/notification", () => ({ notifyOwner: mocks.notify }));
import { spacesRouter } from "./spaces-router";

// Must point at a deliberately ephemeral local database, never the managed DSN.
const isolatedUrl = process.env.SPACE_SUBMIT_ISOLATED_DATABASE_URL;
const suite = isolatedUrl ? describe : describe.skip;
let connection: mysql.Connection;
const input = {
  submitterName: "Postulante sintético QA", submitterEmail: "nobody@example.invalid",
  submitterPhone: "3000000000", submitterCompany: "", submitterDocument: "",
  spaceName: "Predio sintético aislado", spaceType: "gas_station" as const,
  address: "Dirección sintética 123", city: "Bogotá", department: "Bogotá D.C.",
  latitude: "4.60000000", longitude: "-74.10000000", availableAreaM2: "12000",
  parkingSpots: 5, estimatedDailyVehicles: 12000, estimatedEvPercent: 2,
  operatingHoursStart: "06:00", operatingHoursEnd: "22:00", is24Hours: true,
};
const context = () => ({ user: null, req: { headers: {}, socket: {} }, res: {} } as TrpcContext);

suite("spaces.submit contra esquema real en MySQL efímero", () => {
  beforeAll(async () => {
    const url = new URL(isolatedUrl!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/space_submit_isolated") {
      throw new Error("ISOLATED_DATABASE_REQUIRED");
    }
    connection = await mysql.createConnection(isolatedUrl!);
    mocks.getDb.mockResolvedValue(drizzle(connection));
    mocks.settings.mockResolvedValue({ precioVentaDefault: 1800, costoEnergiaRed: 700 });
    mocks.notify.mockResolvedValue(true);
  });
  afterAll(async () => { await connection?.end(); });

  it("guarda el formulario público con opcionales vacíos y bitácora solar en la misma transacción", async () => {
    const result = await spacesRouter.createCaller(context()).submit(input);
    expect(result.code).toMatch(/^SPE-\d{4}-\d{4}$/);
    expect(result.submissionId).toBeGreaterThan(0);
    const db = drizzle(connection);
    const [row] = await db.select().from(spaceSubmissions).where(eq(spaceSubmissions.id, result.submissionId));
    expect(row.spaceName).toBe(input.spaceName);
    expect(Number(row.latitude)).toBe(4.6);
    expect(Number(row.availableAreaM2)).toBe(12000);
    expect(row.hasSolarPanels).toBe(0);
    const [history] = await db.select().from(spaceSolarScopeHistory).where(eq(spaceSolarScopeHistory.submissionId, result.submissionId));
    expect(history.changeSource).toBe("SUBMISSION");
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it("un rechazo MySQL real no expone SQL ni datos y no guarda la postulación", async () => {
    const [before]: any = await connection.query("SELECT COUNT(*) AS total FROM space_submissions");
    const error = await spacesRouter.createCaller(context()).submit({ ...input, spaceName: "PRIVATE_LONG_NAME".repeat(30) })
      .then(() => null, (failure: any) => failure);
    expect(error?.code).toBe("INTERNAL_SERVER_ERROR");
    expect(error?.message).toMatch(/Referencia: [a-f0-9]{12}\./);
    expect(error?.message).not.toMatch(/PRIVATE_|insert into|params:|Failed query/);
    const [after]: any = await connection.query("SELECT COUNT(*) AS total FROM space_submissions");
    expect(after[0].total).toBe(before[0].total);
  });

  it("revierte también el INSERT del espacio cuando MySQL rechaza su bitácora", async () => {
    const [before]: any = await connection.query("SELECT COUNT(*) AS total FROM space_submissions");
    await connection.query("CREATE TRIGGER isolated_reject_history BEFORE INSERT ON space_solar_scope_history FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PRIVATE_HISTORY_SENTINEL'");
    try {
      const error = await spacesRouter.createCaller(context()).submit(input).then(() => null, (failure: any) => failure);
      expect(error?.code).toBe("INTERNAL_SERVER_ERROR");
      expect(error?.message).not.toMatch(/PRIVATE_|insert into|params:|Failed query/);
      const [after]: any = await connection.query("SELECT COUNT(*) AS total FROM space_submissions");
      expect(after[0].total).toBe(before[0].total);
    } finally { await connection.query("DROP TRIGGER isolated_reject_history"); }
  });
});
