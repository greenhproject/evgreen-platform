import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ db: null as any, store: vi.fn(), download: vi.fn() }));
vi.mock("../../_core/env", () => ({ ENV: { cookieSecret: "unit-test-secret-not-production" } }));
vi.mock("../../db", () => ({ getDb: async () => m.db }));
vi.mock("../../email/resend-client", () => ({ getResendClient: async () => { throw new Error("NO_EMAIL"); } }));
vi.mock("./document-storage", () => ({ storeEncryptedDocument: m.store, downloadEncryptedDocument: m.download }));
import { MemoryFeasibilityDb } from "./test-memory-db";
import { spaceSubmissions } from "../../../drizzle/schema";
import { spaceFeasibilityRequests as requests, spaceFeasibilityDocuments as documents } from "../../../drizzle/space-feasibility-schema";
import { ensureFeasibilityRequest, frozenInvitation, resendInvitationForSubmission } from "./service";
import { feasibilityRouter } from "./router";
import * as portal from "./portal";
import { requiredFeasibilityDocuments } from "../../../shared/space-feasibility";
import { buildInvitationPayload } from "./email";

const context = { user: null, req: {}, res: {} } as any;
const caller = () => feasibilityRouter.createCaller(context);
const submission = {
  id: 1, code: "UNIT-GRID-1", spaceName: "Espacio sintético", city: "La Calera", department: "Cundinamarca", address: "Calle de ejemplo 123",
  letterAcceptedAt: new Date("2026-12-17T20:00:00Z"), letterSignerName: "Propietario Ejemplo", letterSignerDocument: "1000000000",
  submitterName: "Contacto Ejemplo", submitterDocument: "2000000000", submitterCompany: "Propiedad Ejemplo SAS", submitterEmail: "unit@example.invalid",
  submitterPhone: "NO_EXPOSE", letterToken: "NO_EXPOSE_LETTER", signedLetterPdfKey: "NO_EXPOSE_STORAGE", letterSignerIp: "NO_EXPOSE_IP",
};
let db: MemoryFeasibilityDb;
let token: string;
beforeEach(async () => {
  db = new MemoryFeasibilityDb(); m.db = db; vi.clearAllMocks();
  m.store.mockResolvedValue({ storageKey: "encrypted-unit", sha256: "hash", encryptionVersion: 1, envelopeKeyVersion: "v1-unit" });
  db.table(spaceSubmissions).push({ ...submission });
  token = (await ensureFeasibilityRequest(db, submission)).token;
});
async function fields() {
  const draft = await caller().getAuthorizationDraft({ token });
  return { ...draft.fields, propertyId: "50N-0000000", companyNit: "900000000-1" };
}
const unitPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n").toString("base64");
async function uploadAll(version: number) {
  for (const documentType of requiredFeasibilityDocuments("NATURAL", version)) {
    await caller().uploadDocument({ token, documentType, fileName: "unit.pdf", mimeType: "application/pdf", base64: unitPdf, privacyConsent: true });
  }
}

describe("autorización dinámica por token y sin firma automática", () => {
  it("usa POST, precarga firmante y predio del espacio validado y excluye metadatos ajenos", async () => {
    await portal.setApplicantType(token, "NATURAL");
    const result = await caller().getAuthorizationDraft({ token });
    expect(result).toMatchObject({ applicantType: "NATURAL", fields: { ownerName: submission.letterSignerName, ownerDocument: submission.letterSignerDocument, city: "La Calera", address: submission.address, propertyId: "", companyNit: "" } });
    expect(JSON.stringify(result)).not.toContain("NO_EXPOSE");
    expect(JSON.stringify(result)).not.toContain(token);
    for (const name of ["getAuthorizationDraft", "downloadAuthorizationTemplate"]) expect((feasibilityRouter._def.procedures as any)[name]._def.type).toBe("mutation");
  });
  it("descargar PDF no cambia firma, expediente, documentos ni datos del propietario", async () => {
    await portal.setApplicantType(token, "NATURAL");
    const before = JSON.stringify([...db.rows]);
    const writes = db.writes.length;
    const result = await caller().downloadAuthorizationTemplate({ token, applicantType: "NATURAL", fields: { ...(await fields()), ownerName: "Nombre corregido para el formato" }, confirmed: true });
    expect(result.mimeType).toBe("application/pdf");
    expect(Buffer.from(result.base64, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(JSON.stringify([...db.rows])).toBe(before);
    expect(db.writes).toHaveLength(writes);
    expect(m.store).not.toHaveBeenCalled();
  });
  it("no permite fechas enviadas por el cliente, firma antigua ni confirmación falsa", async () => {
    await portal.setApplicantType(token, "NATURAL");
    const payload = { token, fields: await fields(), applicantType: "NATURAL" as const, confirmed: true as const };
    for (const extra of [{ issuedAt: "2026-12-02" }, { signature: "old" }, { confirmed: false }]) await expect(caller().downloadAuthorizationTemplate({ ...payload, ...extra } as any)).rejects.toThrow();
    expect(m.store).not.toHaveBeenCalled();
  });
  it("exige propietario, predio, operador y empresa/NIT si es jurídica", async () => {
    await portal.setApplicantType(token, "JURIDICA");
    const payload = { token, fields: await fields(), applicantType: "JURIDICA" as const, confirmed: true as const };
    for (const key of ["ownerName", "ownerDocument", "propertyId", "gridOperator", "companyName", "companyNit"]) await expect(caller().downloadAuthorizationTemplate({ ...payload, fields: { ...payload.fields, [key]: " " } })).rejects.toThrow();
    expect((await caller().downloadAuthorizationTemplate(payload)).mimeType).toBe("application/pdf");
  });
  it("detecta cambio de tipo de solicitante antes de descargar", async () => {
    await portal.setApplicantType(token, "NATURAL");
    const data = await fields();
    await portal.setApplicantType(token, "JURIDICA");
    await expect(caller().downloadAuthorizationTemplate({ token, applicantType: "NATURAL", fields: data, confirmed: true })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rechaza token inválido, caducado, revocado, token de carta y espacio eliminado", async () => {
    await portal.setApplicantType(token, "NATURAL");
    const data = await fields();
    for (const badToken of ["f".repeat(64), submission.letterToken]) await expect(caller().getAuthorizationDraft({ token: badToken })).rejects.toThrow();
    const row = db.table(requests)[0];
    for (const change of [{ expiresAt: new Date(0) }, { revokedAt: new Date() }]) {
      const saved = { ...row }; Object.assign(row, change);
      await expect(caller().getAuthorizationDraft({ token })).rejects.toThrow();
      await expect(caller().downloadAuthorizationTemplate({ token, applicantType: "NATURAL", fields: data, confirmed: true })).rejects.toThrow();
      Object.assign(row, saved);
    }
    db.table(spaceSubmissions).splice(0);
    await expect(caller().getAuthorizationDraft({ token })).rejects.toThrow();
  });
  it("el borrador es propio del token y no mezcla postulantes entre espacios", async () => {
    await portal.setApplicantType(token, "NATURAL");
    const second = { ...submission, id: 2, code: "UNIT-GRID-2", letterSignerName: "Otro propietario" };
    db.table(spaceSubmissions).push(second);
    const token2 = (await ensureFeasibilityRequest(db, second)).token;
    await portal.setApplicantType(token2, "NATURAL");
    expect((await caller().getAuthorizationDraft({ token: token2 })).fields.ownerName).toBe("Otro propietario");
    expect((await caller().getAuthorizationDraft({ token })).fields.ownerName).toBe("Propietario Ejemplo");
  });
});

describe("requisitos v2 y conservación documental histórica", () => {
  it("nuevo correo y expediente piden 4/5 documentos incluida la autorización", async () => {
    const request = db.table(requests)[0];
    expect(request.requirementsVersion).toBe(2);
    const email = frozenInvitation(request);
    expect(email.html).toContain("Persona natural: 4 documentos");
    expect(email.html).toContain("Persona jurídica: 5 documentos");
    expect(email.html).toContain("Autorización firmada para trámites ante el operador de red");
    expect(email.html).toContain("No reutilizamos la firma");
    await portal.setApplicantType(token, "NATURAL");
    await uploadAll(1);
    await expect(portal.submitDocuments(token, true)).rejects.toThrow("todos");
    expect((await portal.getPortal(token)).missingDocuments).toEqual(["AUTORIZACION_OPERADOR_RED"]);
    await caller().uploadDocument({ token, documentType: "AUTORIZACION_OPERADOR_RED", fileName: "autorizacion-firmada.pdf", mimeType: "application/pdf", base64: unitPdf, privacyConsent: true });
    const result = await portal.submitDocuments(token, true);
    expect(result.status).toBe("EN_REVISION");
    expect(result.documents.find(d => d.documentType === "AUTORIZACION_OPERADOR_RED")?.reviewStatus).toBe("RECIBIDO");
  });
  it("expediente v1 completo no se reabre ni exige aceptación o documento nuevos", async () => {
    db.table(requests)[0].requirementsVersion = 1;
    await portal.setApplicantType(token, "NATURAL");
    await uploadAll(1);
    await portal.submitDocuments(token, true);
    for (const document of db.table(documents)) await portal.reviewDocument(document.id, "APROBADO", "Legible", 7);
    const before = JSON.stringify([...db.rows]);
    const result = await caller().getPortal({ token });
    expect(result).toMatchObject({ requirementsVersion: 1, status: "COMPLETO", missingDocuments: [] });
    expect(result.documents).toHaveLength(3);
    await ensureFeasibilityRequest(db, submission);
    expect(JSON.stringify([...db.rows])).toBe(before);
    const legacyEmail = buildInvitationPayload(submission, token, 2, undefined, 1);
    expect(legacyEmail.html).toContain("Persona natural: 3 documentos");
    expect(legacyEmail.html).not.toContain("Autorización firmada para trámites");
  });
});
