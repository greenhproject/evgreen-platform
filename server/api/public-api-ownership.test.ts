import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import http from "http";
import { MySqlDialect } from "drizzle-orm/mysql-core";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(), execute: vi.fn(), getStation: vi.fn(), sendCommand: vi.fn(),
}));
vi.mock("../db", () => ({
  getDb: mocks.getDb,
  getEvgreenNetworkStationById: mocks.getStation,
  getChargingStationById: mocks.getStation,
}));
vi.mock("../ocpp/csms-dual", () => ({ dualCSMS: { sendGenericCommand: mocks.sendCommand } }));
vi.mock("../ocpp/connection-manager", () => ({ getAllConnections: () => [] }));

import publicApi from "./public-api";

const dialect = new MySqlDialect();
const rendered = (index: number) => dialect.sqlToQuery(mocks.execute.mock.calls[index][0]);
const investorKey = {
  id: 891, userId: 2, userName: "Former owner", userEmail: "owner@example.invalid",
  userRole: "investor", name: "History QA", organizationId: 10,
};

describe("public API financial ownership attribution", () => {
  const app = express();
  const server = http.createServer(app);
  let base = "";

  beforeAll(async () => {
    app.use(express.json()); app.use("/api/v1", publicApi);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    base = `http://127.0.0.1:${address.port}/api/v1`;
  });
  afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDb.mockResolvedValue({ execute: mocks.execute });
    mocks.execute.mockResolvedValue([[]]).mockResolvedValueOnce([[investorKey]]).mockResolvedValueOnce([]);
  });

  const get = (path: string) => fetch(`${base}${path}`, { headers: { "x-api-key": "isolated-ownership-test" } });

  it("uses canonical transaction IDs for investor history, preserves tenant filtering and parameterizes dates", async () => {
    const response = await get("/transactions?stationId=8&status=COMPLETED&from=2026-12-01&to=2026-12-23");
    expect(response.status).toBe(200);
    const query = rendered(2);
    expect(query.sql).toContain("FROM transactions ct");
    expect(query.sql).not.toContain("FROM charging_transactions ct");
    expect(query.sql).toContain("h.transaction_id_cutoff >= ct.id");
    expect(query.sql).toContain("h.station_id = ct.stationId");
    expect(query.sql).toContain("cs.organization_id = ?");
    expect(query.sql).toContain("cp.paymentStatus = 'COMPLETED'");
    expect(query.params).toContain(2); expect(query.params).toContain(10);
    expect(query.params).toContain("2026-12-01"); expect(query.params).toContain("2026-12-23");
    expect(mocks.sendCommand).not.toHaveBeenCalled();
  });

  it("keeps operational station counts current while scoping overview revenue historically", async () => {
    const response = await get("/stats/overview");
    expect(response.status).toBe(200);
    expect(rendered(2).sql).toContain("cs.ownerId = 2");
    expect(rendered(2).sql).not.toContain("station_ownership_changes");
    const financial = rendered(3);
    expect(financial.sql).toContain("FROM transactions ct");
    expect(financial.sql).toContain("h.transaction_id_cutoff >= ct.id");
    expect(financial.sql).toContain("cs.organization_id = ?");
    expect(financial.params).toEqual(expect.arrayContaining([2, 10]));
  });

  it("scopes grouped investor energy and revenue to canonical IDs without changing grouping", async () => {
    const response = await get("/stats/energy?period=monthly&days=365&stationId=8");
    expect(response.status).toBe(200);
    const query = rendered(2);
    expect(query.sql).toContain("FROM transactions ct");
    expect(query.sql).toContain("h.transaction_id_cutoff >= ct.id");
    expect(query.sql).toContain("DATE_FORMAT(startTime, '%Y-%m')");
    expect(query.params).toEqual(expect.arrayContaining([2, 8, 10, 365]));
  });

  it("does not change non-investor charging-session history to canonical financial data", async () => {
    mocks.execute.mockReset().mockResolvedValue([[]])
      .mockResolvedValueOnce([[{ ...investorKey, userRole: "staff" }]])
      .mockResolvedValueOnce([]);
    const response = await get("/transactions");
    expect(response.status).toBe(200);
    expect(rendered(2).sql).toContain("FROM charging_transactions ct");
    expect(rendered(2).sql).not.toContain("station_ownership_changes");
  });

  it("does not consult former-owner financial scope for operational station details", async () => {
    mocks.getStation.mockResolvedValue(null);
    const response = await get("/stations/8");
    expect(response.status).toBe(404);
    expect(mocks.getStation).toHaveBeenCalledWith(8);
    expect(mocks.execute).toHaveBeenCalledTimes(2);
    expect(mocks.sendCommand).not.toHaveBeenCalled();
  });
});
