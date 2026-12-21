import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  db: null as any,
  store: vi.fn(),
  download: vi.fn(),
}));
vi.mock("../../_core/env", () => ({
  ENV: { cookieSecret: "unit-test-secret-only-not-real" },
}));
vi.mock("../../db", () => ({ getDb: async () => mocks.db }));
vi.mock("../../email/resend-client", () => ({
  getResendClient: async () => {
    throw new Error("No email in portal tests");
  },
}));
vi.mock("./document-storage", () => ({
  storeEncryptedDocument: mocks.store,
  downloadEncryptedDocument: mocks.download,
}));
import { MemoryFeasibilityDb } from "./test-memory-db";
import { spaceSubmissions } from "../../../drizzle/schema";
import {
  spaceFeasibilityRequests as requests,
  spaceFeasibilityDocuments as documents,
} from "../../../drizzle/space-feasibility-schema";
import { ensureFeasibilityRequest } from "./service";
import { feasibilityRouter } from "./router";
import { requiredFeasibilityDocuments } from "../../../shared/space-feasibility";
import * as portal from "./portal";

let db: MemoryFeasibilityDb;
let token: string;
const pdf = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
);
const submission = {
  id: 1,
  submitterEmail: "unit@example.invalid",
  spaceName: "Unit Space",
  city: "Bogotá",
  code: "UNIT-1",
  letterAcceptedAt: new Date(),
  letterToken: "must-never-expose",
  submitterDocument: "must-never-expose",
  submitterPhone: "must-never-expose",
};
const context = (role: string | null) =>
  ({ user: role ? { id: 17, role } : null, req: {}, res: {} }) as any;
beforeEach(async () => {
  db = new MemoryFeasibilityDb();
  mocks.db = db;
  mocks.store
    .mockReset()
    .mockResolvedValue({
      storageKey: "must-never-expose-key",
      sha256: "hash",
      encryptionVersion: 1,
      envelopeKeyVersion: "v1-unit",
    });
  mocks.download
    .mockReset()
    .mockResolvedValue({
      base64: pdf.toString("base64"),
      fileName: "doc.pdf",
      mimeType: "application/pdf",
    });
  db.table(spaceSubmissions).push({ ...submission });
  token = (await ensureFeasibilityRequest(db, submission)).token;
});
async function upload(type: any, inputToken = token) {
  return portal.uploadDocument({
    token: inputToken,
    documentType: type,
    fileName: "doc.pdf",
    mimeType: "application/pdf",
    base64: pdf.toString("base64"),
    privacyConsent: true,
  });
}
describe("feasibility portal contract and access", () => {
  it("public response is a whitelist without tokens, keys, email metadata or unnecessary PII", async () => {
    const result = await feasibilityRouter
      .createCaller(context(null))
      .getPortal({ token });
    expect(Object.keys(result).sort()).toEqual(
      [
        "submissionId",
        "spaceName",
        "code",
        "city",
        "requirementsVersion",
        "applicantType",
        "status",
        "expiresAt",
        "documents",
        "missingDocuments",
      ].sort()
    );
    expect(JSON.stringify(result)).not.toContain(token);
    expect(JSON.stringify(result)).not.toContain("must-never-expose");
    expect(JSON.stringify(result)).not.toContain("unit@example");
    for (const name of [
      "getPortal",
      "downloadPublicDocument",
      "downloadDocument",
    ])
      expect((feasibilityRouter._def.procedures as any)[name]._def.type).toBe(
        "mutation"
      );
  });
  it("staff/admin may query email state, commercial/user/anonymous may not", async () => {
    for (const role of ["admin", "staff"])
      expect(
        await feasibilityRouter
          .createCaller(context(role))
          .getRequest({ submissionId: 1 })
      ).toMatchObject({ emailStatus: "PENDIENTE", emailAttempts: 0 });
    for (const role of ["comercial", "user", null])
      await expect(
        feasibilityRouter
          .createCaller(context(role))
          .getRequest({ submissionId: 1 })
      ).rejects.toThrow();
    expect(
      await feasibilityRouter
        .createCaller(context("staff"))
        .getRequest({ submissionId: 123 })
    ).toBeNull();
  });
  it("expired, revoked and old letter tokens are rejected before portal operations", async () => {
    await expect(portal.getPortal("must-never-expose")).rejects.toThrow();
    db.table(requests)[0].expiresAt = new Date(0);
    await expect(portal.getPortal(token)).rejects.toThrow("vencido");
    db.table(requests)[0].expiresAt = new Date(Date.now() + 100000);
    db.table(requests)[0].revokedAt = new Date();
    await expect(portal.getPortal(token)).rejects.toThrow();
  });
  it("cross-space document IDs cannot be downloaded with another space's token", async () => {
    await portal.setApplicantType(token, "NATURAL");
    await upload("RECIBO_ENERGIA");
    const other = { ...submission, id: 2, code: "UNIT-2" };
    db.table(spaceSubmissions).push(other);
    const token2 = (await ensureFeasibilityRequest(db, other)).token;
    await expect(
      portal.downloadPublicDocument(token2, db.table(documents)[0].id)
    ).rejects.toThrow("Documento no encontrado");
    expect(mocks.download).not.toHaveBeenCalled();
    expect(
      await portal.downloadPublicDocument(token, db.table(documents)[0].id)
    ).toHaveProperty("base64");
  });
  it("requires literal privacy consent and valid current document type", async () => {
    const caller = feasibilityRouter.createCaller(context(null));
    await expect(
      caller.submitDocuments({ token, privacyConsent: false } as any)
    ).rejects.toThrow();
    await expect(upload("RECIBO_ENERGIA")).rejects.toThrow("Selecciona");
    await portal.setApplicantType(token, "NATURAL");
    await expect(upload("CAMARA_COMERCIO")).rejects.toThrow();
    expect(mocks.store).not.toHaveBeenCalled();
  });
  it("space deletion invalidates all public token operations while retaining encrypted file metadata", async () => {
    await portal.setApplicantType(token, "NATURAL");
    await upload("RECIBO_ENERGIA");
    const document = db.table(documents)[0];
    db.table(spaceSubmissions).splice(0);
    await expect(portal.getPortal(token)).rejects.toThrow("espacio");
    await expect(
      portal.downloadPublicDocument(token, document.id)
    ).rejects.toThrow("espacio");
    await expect(upload("RECIBO_ENERGIA")).rejects.toThrow("espacio");
    await expect(portal.setApplicantType(token, "JURIDICA")).rejects.toThrow(
      "espacio"
    );
    await expect(portal.submitDocuments(token, true)).rejects.toThrow(
      "espacio"
    );
    expect(db.table(documents)).toHaveLength(1);
    expect(db.table(requests)).toHaveLength(1);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("public and staff errors never expose generic SQL, payload or token failures", async () => {
    vi.spyOn(db, "select").mockImplementation(() => {
      throw new Error(`SELECT token_hash secret ${token}`);
    });
    for (const call of [
      () => feasibilityRouter.createCaller(context(null)).getPortal({ token }),
      () =>
        feasibilityRouter
          .createCaller(context("staff"))
          .getRequest({ submissionId: 1 }),
    ]) {
      const error = await call().catch(value => value);
      expect(error.code).toBe("INTERNAL_SERVER_ERROR");
      expect(error.message).toContain("No fue posible");
      expect(error.message).not.toContain(token);
      expect(error.message).not.toContain("SELECT");
      expect(error.cause).toBeUndefined();
    }
  });
});
describe("feasibility document requirements and retained history", () => {
  it.each(["NATURAL", "JURIDICA"] as const)(
    "requires all %s documents before submission and never autoapproves",
    async applicantType => {
      const initial = await portal.setApplicantType(token, applicantType);
      const required = requiredFeasibilityDocuments(applicantType);
      expect(initial.missingDocuments).toHaveLength(
        applicantType === "NATURAL" ? 4 : 5
      );
      await expect(portal.submitDocuments(token, true)).rejects.toThrow(
        "todos"
      );
      for (const type of required) await upload(type);
      const result = await portal.submitDocuments(token, true);
      expect(result.status).toBe("EN_REVISION");
      expect(result.missingDocuments).toEqual([]);
      expect(
        result.documents.every(doc => doc.reviewStatus === "RECIBIDO")
      ).toBe(true);
      for (const doc of result.documents)
        await portal.reviewDocument(doc.id, "APROBADO", "Legible", 17);
      expect((await portal.getPortal(token)).status).toBe("COMPLETO");
    }
  );
  it("replacement keeps reviewed historical rows and uses incremented versions, one current file", async () => {
    await portal.setApplicantType(token, "NATURAL");
    await upload("RECIBO_ENERGIA");
    const old = db.table(documents)[0];
    await portal.reviewDocument(old.id, "RECHAZADO", "No legible", 17);
    await Promise.all([upload("RECIBO_ENERGIA"), upload("RECIBO_ENERGIA")]);
    const rows = db.table(documents);
    expect(rows.map(row => row.version)).toEqual([1, 2, 3]);
    expect(rows.filter(row => row.isCurrent === 1)).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      reviewStatus: "RECHAZADO",
      reviewNote: "No legible",
      isCurrent: 0,
    });
    expect(rows[0].reviewHistory).toContain("No legible");
    await expect(
      portal.reviewDocument(old.id, "APROBADO", "stale", 17)
    ).rejects.toThrow("reemplazado");
    await expect(portal.downloadPublicDocument(token, old.id)).rejects.toThrow(
      "no encontrado"
    );
    expect(await portal.downloadDocument(old.id)).toHaveProperty("base64");
  });
  it("failed storage upload never demotes current document and repeated reviews append audit", async () => {
    await portal.setApplicantType(token, "NATURAL");
    await upload("RECIBO_ENERGIA");
    const old = db.table(documents)[0];
    mocks.store.mockRejectedValueOnce(new Error("unit storage failure"));
    await expect(upload("RECIBO_ENERGIA")).rejects.toThrow();
    expect(old.isCurrent).toBe(1);
    expect(db.table(documents)).toHaveLength(1);
    await portal.reviewDocument(old.id, "RECHAZADO", "Primera revisión", 17);
    await portal.reviewDocument(old.id, "APROBADO", "Corregido", 18);
    expect(JSON.parse(old.reviewHistory)).toHaveLength(2);
    expect(old.reviewedBy).toBe(18);
  });
  it("type changes preserve other identity files but evaluate only current required documents", async () => {
    await portal.setApplicantType(token, "NATURAL");
    for (const type of requiredFeasibilityDocuments("NATURAL"))
      await upload(type);
    await portal.submitDocuments(token, true);
    const result = await portal.setApplicantType(token, "JURIDICA");
    expect(result.missingDocuments).toEqual([
      "CAMARA_COMERCIO",
      "IDENTIDAD_REPRESENTANTE",
    ]);
    expect(result.status).toBe("PENDIENTE");
    expect(result.documents).toHaveLength(4);
    await upload("CAMARA_COMERCIO");
    await upload("IDENTIDAD_REPRESENTANTE");
    expect((await portal.submitDocuments(token, true)).status).toBe(
      "EN_REVISION"
    );
    await portal.setApplicantType(token, "NATURAL");
    expect((await portal.getPortal(token)).missingDocuments).toEqual([]);
    expect(db.table(documents)).toHaveLength(6);
  });
  it("rejected files count as missing and review is scoped to the selected actual request", async () => {
    await portal.setApplicantType(token, "NATURAL");
    for (const type of requiredFeasibilityDocuments("NATURAL"))
      await upload(type);
    await portal.submitDocuments(token, true);
    const doc = db.table(documents)[0];
    const result = await portal.reviewDocument(
      doc.id,
      "RECHAZADO",
      "Reemplazar",
      17
    );
    expect(result.missingDocuments).toContain(doc.documentType);
    expect(result.status).toBe("PENDIENTE");
    await expect(portal.submitDocuments(token, true)).rejects.toThrow();
    const update = db.writes.findLast(
      write => write.table === "space_feasibility_documents"
    );
    expect(update?.where).toContain("request_id");
    expect(update?.where).toContain("is_current");
  });
});
