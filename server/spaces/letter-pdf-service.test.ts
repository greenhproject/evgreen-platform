import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { generateLetterAcceptanceEvidencePdf, generateSignedLetterPdf, type LetterPdfData } from "./letter-pdf-service";

const sample: LetterPdfData = {
  code: "SPE-QA-0001",
  spaceName: "Espacio actual sin snapshot",
  spaceType: "parking",
  city: "Bogotá",
  department: "Cundinamarca",
  address: "Dirección actual 123",
  signerName: "María Gómez Histórica",
  signerDocument: "CC-HISTORICA-123456",
  signerIp: "192.0.2.18",
  signerUserAgent: "Synthetic original browser / audit-fixture-2026",
  signedAt: new Date("2026-08-18T16:00:00.000Z"),
  submitterName: "Postulante actual",
  submitterEmail: "fixture@example.invalid",
  submitterPhone: "0000000000",
};
const issuedAt = new Date("2026-12-10T16:45:00.000Z");

function text(pdf: Buffer): string {
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  const result = spawnSync("pdftotext", ["-", "-"], { input: pdf, encoding: "utf8", timeout: 10_000 });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.replace(/\s+/g, " ").trim();
}

describe("PDF real de carta firmada y evidencia histórica, sin BD, storage ni red", () => {
  it("genera el formato firmado existente con tablas reales y huella original en ESM", async () => {
    const pdf = generateSignedLetterPdf(sample);
    const contents = text(pdf);
    expect(contents).toContain("CONSTANCIA DE FIRMA DIGITAL");
    expect(contents).toContain("CONTENIDO DE LA CARTA DE INTENCIÓN");
    expect(contents).toContain("FIRMADO DIGITALMENTE");
    for (const value of [sample.code, sample.spaceName, sample.signerName, sample.signerDocument, sample.signerIp, sample.signerUserAgent, sample.signedAt.toISOString()]) {
      expect(contents).toContain(value);
    }
    const originalHashInput = `${sample.code}|${sample.signerName}|${sample.signerDocument}|${sample.signedAt.toISOString()}|${sample.signerIp}`;
    expect(contents).toContain(createHash("sha256").update(originalHashInput).digest("hex"));
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(0);
  });

  it("reproduce datos históricos con fecha original Bogotá/UTC y fecha de copia separadas", async () => {
    const original = structuredClone(sample);
    const pdf = generateLetterAcceptanceEvidencePdf(sample, issuedAt);
    const contents = text(pdf);
    for (const value of [sample.code, sample.signerName, sample.signerDocument, sample.signerIp, sample.signerUserAgent]) {
      expect(contents).toContain(value);
    }
    expect(contents).toContain("Copia de constancia de aceptación");
    expect(contents).toContain("Emitida desde el registro de firma conservado; no reemplaza el PDF original.");
    expect(contents).toContain("Aceptación original · Bogotá 18/08/2026, 11:00:00");
    expect(contents).toContain(`Aceptación original · UTC ${sample.signedAt.toISOString()}`);
    expect(contents).toContain("Emisión de esta copia · Bogotá 10/12/2026, 11:45:00");
    expect(contents).toContain(`Emisión de esta copia · UTC ${issuedAt.toISOString()}`);
    expect(contents).toContain("no constituye una nueva firma ni modifica la aceptación registrada");
    expect(sample).toEqual(original);
    expect((await PDFDocument.load(pdf)).getCreationDate()?.toISOString()).toBe(issuedAt.toISOString());
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it("no inventa original, cláusulas históricas, huella retrospectiva ni contexto actual", () => {
    const contents = text(generateLetterAcceptanceEvidencePdf(sample, issuedAt));
    for (const forbidden of [
      "FIRMADO DIGITALMENTE", "CONTENIDO DE LA CARTA", "SHA-256:",
      "Autorizo a EVGreen", "Me comprometo", "Verificación de integridad",
      sample.spaceName, sample.address, sample.submitterName, sample.submitterEmail, sample.submitterPhone,
    ]) expect(contents).not.toContain(forbidden);
    expect(contents).toContain("no el contenido de la carta original");
  });

  it("no sustituye IP o navegador ausentes con datos de quien descarga", () => {
    const contents = text(generateLetterAcceptanceEvidencePdf({ ...sample, signerIp: "", signerUserAgent: "" }, issuedAt));
    expect(contents).toContain("IP registrada No registrado");
    expect(contents).toContain("Navegador registrado (User-Agent) No registrado");
    expect(contents).not.toContain("unknown");
  });

  it("conserva completo un User-Agent histórico largo sin hoja extra vacía", async () => {
    const signerUserAgent = "Browser original / " + "detail ".repeat(100) + "END-OF-RECORDED-AGENT";
    const pdf = generateLetterAcceptanceEvidencePdf({ ...sample, signerUserAgent }, issuedAt);
    expect(text(pdf)).toContain(signerUserAgent);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it("rechaza fechas inválidas en vez de aparentar una nueva aceptación", () => {
    expect(() => generateLetterAcceptanceEvidencePdf({ ...sample, signedAt: new Date("invalid") }, issuedAt)).toThrow("fecha de aceptación");
    expect(() => generateLetterAcceptanceEvidencePdf(sample, new Date("invalid"))).toThrow("fecha de emisión");
  });
});
