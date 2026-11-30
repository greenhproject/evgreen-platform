import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ authenticate: vi.fn(), getDb: vi.fn(), process: vi.fn() }));
vi.mock("../_core/sdk", () => ({ sdk: { authenticateRequest: m.authenticate } }));
vi.mock("../db", () => ({ getDb: m.getDb }));
vi.mock("./feasibility/service", () => ({ processPendingFeasibilityInvitations: m.process }));
import { feasibilityEmailRetryHandler } from "./feasibility-scheduled";
function response() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res); res.json.mockReturnValue(res);
  return res as any;
}
function db(rows: any[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  return { select: vi.fn().mockReturnValue({ from }), where };
}
beforeEach(() => { vi.clearAllMocks(); m.process.mockResolvedValue({ attempted: 0, sent: 0 }); });
describe("callback documental durable", () => {
  it("rechaza peticiones anónimas sin consultar BD o enviar", async () => {
    m.authenticate.mockRejectedValueOnce(new Error("unauthorized"));
    const res = response(); await feasibilityEmailRetryHandler({ path: "/api/scheduled/space-feasibility-emails" } as any, res);
    expect(res.status).toHaveBeenCalledWith(403); expect(m.getDb).not.toHaveBeenCalled(); expect(m.process).not.toHaveBeenCalled();
  });
  it.each([{ role: "admin", isCron: false, taskUid: "x" }, { role: "user", isCron: true }])("requiere ambos isCron y taskUid aunque sea admin", async user => {
    m.authenticate.mockResolvedValueOnce(user);
    const res = response(); await feasibilityEmailRetryHandler({} as any, res);
    expect(res.status).toHaveBeenCalledWith(403); expect(m.getDb).not.toHaveBeenCalled();
  });
  it("omite tareas huérfanas con 2xx, ignorando identifiers controlables del body", async () => {
    m.authenticate.mockResolvedValueOnce({ isCron: true, taskUid: "authorized-uid" });
    m.getDb.mockResolvedValueOnce(db([]));
    const res = response(); await feasibilityEmailRetryHandler({ body: { submissionId: 901, taskUid: "injected" } } as any, res);
    expect(res.json).toHaveBeenCalledWith({ ok: true, skipped: "orphan", taskUid: "authorized-uid" }); expect(m.process).not.toHaveBeenCalled();
  });
  it("procesa sólo después de recuperar configuración por UID autenticado", async () => {
    m.authenticate.mockResolvedValueOnce({ isCron: true, taskUid: "authorized-uid" });
    const d = db([{ id: 1, scheduleCronTaskUid: "authorized-uid" }]); m.getDb.mockResolvedValueOnce(d);
    const res = response(); await feasibilityEmailRetryHandler({ body: { submissionId: 901 } } as any, res);
    expect(d.where).toHaveBeenCalledOnce(); expect(m.process).toHaveBeenCalledOnce(); expect(res.json).toHaveBeenCalledWith({ ok: true, taskUid: "authorized-uid", attempted: 0, sent: 0 });
  });
  it("no expone SQL, tokens ni documentos al fallar el procesamiento", async () => {
    m.authenticate.mockResolvedValueOnce({ isCron: true, taskUid: "authorized-uid" }); m.getDb.mockResolvedValueOnce(db([{ id: 1 }]));
    m.process.mockRejectedValueOnce(new Error("SECRET TOKEN SELECT identity"));
    const res = response(); await feasibilityEmailRetryHandler({ path: "/api/scheduled/space-feasibility-emails" } as any, res);
    expect(res.status).toHaveBeenCalledWith(500); expect(JSON.stringify(res.json.mock.calls)).not.toMatch(/SECRET|SELECT|identity/);
  });
});
