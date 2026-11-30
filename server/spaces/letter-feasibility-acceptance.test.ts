import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ ensure: vi.fn() }));
vi.mock("./feasibility/service", () => ({ ensureFeasibilityRequest: mocks.ensure }));
import { commitLetterAcceptance } from "./letter-feasibility-acceptance";
import { spaceSubmissions, spaceStatusHistory } from "../../drizzle/schema";

const submission = { id: 901, spaceName: "Caso sintético", code: "QA-LOCAL", city: "Bogotá", submitterEmail: "owner@example.invalid", letterAcceptedAt: null, spaceStatus: "letter_sent" } as any;
const signature = { signedAt: new Date("2026-11-30T22:00:00Z"), signerName: "Firmante sintético", signerDocument: "SINTETICO", clientIp: "127.0.0.1", userAgent: "QA", pdfUrl: "", pdfKey: "" };
function database(affectedRows = 1) {
  const where = vi.fn().mockResolvedValue([{ affectedRows }]);
  const set = vi.fn().mockReturnValue({ where });
  const values = vi.fn().mockResolvedValue([]);
  const tx = { update: vi.fn().mockReturnValue({ set }), insert: vi.fn().mockReturnValue({ values }) };
  const db = { transaction: vi.fn(async (callback: (tx: any) => Promise<unknown>) => callback(tx)) };
  return { db, tx, where, set, values };
}
beforeEach(() => { vi.clearAllMocks(); mocks.ensure.mockResolvedValue({ requestId: 7, token: "synthetic", url: "/factibilidad/synthetic" }); });
describe("firma y solicitud documental atómicas, sin BD ni proveedor real", () => {
  it("guarda firma, historia y solicitud usando exactamente la misma transacción", async () => {
    const m = database();
    const result = await commitLetterAcceptance(m.db, submission, signature);
    expect(m.db.transaction).toHaveBeenCalledOnce();
    expect(m.tx.update).toHaveBeenCalledWith(spaceSubmissions);
    expect(m.set).toHaveBeenCalledWith(expect.objectContaining({ spaceStatus: "letter_accepted", letterAcceptedAt: "2026-11-30 22:00:00" }));
    expect(m.tx.insert).toHaveBeenCalledWith(spaceStatusHistory);
    expect(mocks.ensure).toHaveBeenCalledWith(m.tx, expect.objectContaining({ id: 901, letterAcceptedAt: "2026-11-30 22:00:00" }), signature.signedAt);
    expect(result.url).toBe("/factibilidad/synthetic");
  });
  it("rechaza el segundo ganador del CAS sin crear historia ni otro expediente", async () => {
    const m = database(0);
    await expect(commitLetterAcceptance(m.db, submission, signature)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(m.tx.insert).not.toHaveBeenCalled();
    expect(mocks.ensure).not.toHaveBeenCalled();
  });
  it("el WHERE contiene id, estado pendiente y aceptación nula", async () => {
    const m = database();
    await commitLetterAcceptance(m.db, submission, signature);
    const condition = m.where.mock.calls[0][0];
    // Drizzle SQL es inspeccionable sin ejecutarlo ni conectar una base.
    const chunks = JSON.stringify(condition, (key, value) => ["table", "schema"].includes(key) ? undefined : value);
    expect(chunks).toContain("letterAcceptedAt");
    expect(chunks).toContain("space_status");
    expect(chunks).toContain("letter_sent");
  });
  it("propaga un fallo al crear el expediente para que la transacción revierta también la firma", async () => {
    const m = database();
    mocks.ensure.mockRejectedValueOnce(new Error("database rollback"));
    await expect(commitLetterAcceptance(m.db, submission, signature)).rejects.toThrow("database rollback");
    expect(m.db.transaction).toHaveBeenCalledOnce();
  });
  it("conserva PDF generado sin regenerarlo y no sustituye el PDF cuando falla su generación", async () => {
    const m = database();
    await commitLetterAcceptance(m.db, submission, { ...signature, pdfUrl: "/stored.pdf", pdfKey: "stored-key" });
    expect(m.set).toHaveBeenCalledWith(expect.objectContaining({ signedLetterPdfUrl: "/stored.pdf", signedLetterPdfKey: "stored-key" }));
    m.set.mockClear();
    await commitLetterAcceptance(m.db, submission, signature);
    expect(m.set.mock.calls[0][0]).not.toHaveProperty("signedLetterPdfUrl");
  });
});
