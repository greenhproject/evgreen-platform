import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ authenticate: vi.fn(), getDb: vi.fn(), expire: vi.fn(), events: vi.fn() }));
vi.mock("../_core/sdk", () => ({ sdk: { authenticateRequest: m.authenticate } }));
vi.mock("../db", () => ({ getDb: m.getDb }));
vi.mock("./service", () => ({ processMerchantRewardsExpiry: m.expire }));
vi.mock("./integration-events", () => ({ processMerchantIntegrationJobs: m.events }));
import { merchantRewardsScheduledHandler } from "./scheduled";
function response() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res); res.json.mockReturnValue(res); return res as any;
}
function database(rows: any[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  return { select: vi.fn().mockReturnValue({ from }), where };
}
beforeEach(() => { vi.clearAllMocks(); m.expire.mockResolvedValue({ expired: 0 }); m.events.mockResolvedValue({ processed: 0 }); });
describe("Procesamiento durable de comercios", () => {
  it("rechaza llamadas anónimas antes de consultar la base de datos", async () => {
    m.authenticate.mockRejectedValue(new Error("unauthorized"));
    const res = response(); await merchantRewardsScheduledHandler({} as any, res);
    expect(res.status).toHaveBeenCalledWith(403); expect(m.getDb).not.toHaveBeenCalled();
  });
  it.each([{ role: "admin", isCron: false, taskUid: "x" }, { isCron: true }])("exige identidad cron y UID aunque el usuario sea administrador", async user => {
    m.authenticate.mockResolvedValue(user); const res = response(); await merchantRewardsScheduledHandler({} as any, res);
    expect(res.status).toHaveBeenCalledWith(403); expect(m.events).not.toHaveBeenCalled();
  });
  it("ignora identificadores del body y omite tareas huérfanas", async () => {
    m.authenticate.mockResolvedValue({ isCron: true, taskUid: "trusted" }); m.getDb.mockResolvedValue(database([]));
    const res = response(); await merchantRewardsScheduledHandler({ body: { taskUid: "forged", merchantId: 1 } } as any, res);
    expect(res.json).toHaveBeenCalledWith({ ok: true, skipped: "orphan", taskUid: "trusted" });
    expect(m.expire).not.toHaveBeenCalled(); expect(m.events).not.toHaveBeenCalled();
  });
  it("procesa lote acotado y eventos después de comprobar la configuración", async () => {
    m.authenticate.mockResolvedValue({ isCron: true, taskUid: "trusted" }); m.getDb.mockResolvedValue(database([{ id: 1 }]));
    const res = response(); await merchantRewardsScheduledHandler({} as any, res);
    expect(m.expire).toHaveBeenCalledWith({ limit: 50 }); expect(m.events).toHaveBeenCalledOnce();
    expect(res.json).toHaveBeenCalledWith({ ok: true, taskUid: "trusted", expiry: { expired: 0 }, events: { processed: 0 } });
  });
  it("no filtra SQL, tokens ni datos personales si falla un trabajo", async () => {
    m.authenticate.mockResolvedValue({ isCron: true, taskUid: "trusted" }); m.getDb.mockResolvedValue(database([{ id: 1 }]));
    m.events.mockRejectedValue(new Error("SELECT secret merchant-client@example.com"));
    const res = response(); await merchantRewardsScheduledHandler({} as any, res);
    expect(res.status).toHaveBeenCalledWith(500); expect(JSON.stringify(res.json.mock.calls)).not.toMatch(/SELECT|secret|merchant-client/);
  });
});
