import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import * as current from "../../shared/space-letter-content";
import * as legacy from "../../shared/space-letter-content-legacy";
import { generateLetterEmailHTML } from "./spaces-router";
import { generateCompleteRecordedLetterPdf, generateSignedLetterPdf, type LetterPdfData } from "./letter-pdf-service";

const data: LetterPdfData = {
  code: "SYNTHETIC-WITHDRAWAL", spaceName: "Espacio sintético no persistido", spaceType: "parking",
  city: "Bogotá", department: "Cundinamarca", address: "Dirección sintética",
  signerName: "Firmante sintético", signerDocument: "000000000", signerIp: "192.0.2.1",
  signerUserAgent: "QA sin red ni persistencia", signedAt: new Date("2026-12-17T22:00:00Z"),
  submitterName: "Postulante sintético", submitterEmail: "qa@example.invalid", submitterPhone: "0000000",
};
function pdfText(bytes: Buffer) {
  const result = spawnSync("pdftotext", ["-", "-"], { input: bytes, encoding: "utf8", timeout: 10000 });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.replace(/\s+/g, " ").trim();
}
const email = () => generateLetterEmailHTML({
  submitterName: data.submitterName, spaceName: data.spaceName, city: data.city,
  address: data.address, spaceType: data.spaceType, code: data.code,
  acceptUrl: "https://app.evgreen.lat/carta-intencion/qa-not-a-real-token",
});

describe("desistimiento informado: sólo futuras aceptaciones y sin ejecutar cobros", () => {
  it("versiona el cambio y fija el importe en pesos colombianos", () => {
    expect(current.SPACE_LETTER_VERSION).toBe("2026-12-17.1");
    expect(legacy.SPACE_LETTER_VERSION).toBe("2026-12-10.2");
    expect(current.SPACE_LETTER_WITHDRAWAL_AMOUNT_COP).toBe(1000000);
    expect(current.SPACE_LETTER_WITHDRAWAL_CLAUSE).toContain("valor único de $1.000.000 COP (un millón de pesos colombianos)");
  });
  it("exige desistimiento después de firma y de inicio de estudios o trámites, no sólo firma", () => {
    const clause = current.SPACE_LETTER_WITHDRAWAL_CLAUSE;
    expect(clause).toContain("Si desisto de continuar con el proceso de evaluación del espacio después de firmar esta carta y de que EVGreen haya iniciado estudios técnicos o trámites");
    expect(clause).toContain("requiere constancia del inicio de los estudios o trámites");
    expect(clause).toContain("no se genera por el envío de la carta ni por la sola firma sin dicho inicio");
    expect(current.SPACE_LETTER_LEGAL_NOTE).toContain("La firma no implica que los estudios o trámites ya hayan comenzado");
  });
  it("hace explícito el supuesto económico en la fórmula que marca el firmante", () => {
    expect(current.SPACE_LETTER_ACCEPTANCE).toContain("pago único de $1.000.000 COP");
    expect(current.SPACE_LETTER_ACCEPTANCE).toContain("únicamente después de mi firma y del inicio de estudios o trámites por EVGreen");
    expect(current.SPACE_LETTER_ALLY_TERMS).toContain(current.SPACE_LETTER_WITHDRAWAL_CLAUSE);
    expect(current.SPACE_LETTER_TEXT).not.toContain("no constituye un contrato vinculante");
    expect(current.SPACE_LETTER_LEGAL_NOTE).toContain("sin perjuicio de la condición de desistimiento aquí aceptada");
  });
  it("informa la cláusula íntegra y la versión en el correo, antes del botón de firma", () => {
    const html = email();
    expect(html).toContain(current.SPACE_LETTER_WITHDRAWAL_TITLE);
    expect(html).toContain(current.SPACE_LETTER_WITHDRAWAL_CLAUSE);
    expect(html).toContain(`Versión del documento: ${current.SPACE_LETTER_VERSION}`);
    expect(html.indexOf(current.SPACE_LETTER_WITHDRAWAL_CLAUSE)).toBeLessThan(html.indexOf('class="cta-link"'));
    expect(html.split(current.SPACE_LETTER_WITHDRAWAL_CLAUSE)).toHaveLength(2);
  });
  it("conserva en el PDF nuevo el texto íntegro que se presenta al cliente", () => {
    const text = pdfText(generateSignedLetterPdf(data));
    expect(text).toContain(current.SPACE_LETTER_WITHDRAWAL_CLAUSE);
    expect(text).toContain(current.SPACE_LETTER_ACCEPTANCE);
    expect(text).toContain(`Versión del texto: ${current.SPACE_LETTER_VERSION}`);
  });
  it.each(["2026-08-18T11:00:00Z", "2026-12-17T22:00:00Z", "2027-01-01T00:00:00Z"])(
    "no añade el cobro a referencias históricas por fecha de firma o descarga: %s", signedAt => {
      const text = pdfText(generateCompleteRecordedLetterPdf({ ...data, signedAt: new Date(signedAt) }, new Date("2027-02-01T00:00:00Z")));
      expect(text).toContain(`Texto de referencia: ${legacy.SPACE_LETTER_VERSION}`);
      expect(text).toContain(legacy.SPACE_LETTER_ACCEPTANCE);
      for (const term of legacy.SPACE_LETTER_ALLY_TERMS) expect(text).toContain(term);
      for (const forbidden of ["1.000.000", "desistimiento", current.SPACE_LETTER_VERSION, current.SPACE_LETTER_WITHDRAWAL_CLAUSE]) expect(text).not.toContain(forbidden);
    },
  );
  it("mantiene el texto legacy completo sin obligaciones económicas nuevas", () => {
    expect(legacy.SPACE_LETTER_ALLY_TERMS).toHaveLength(4);
    expect(legacy.SPACE_LETTER_TEXT).not.toMatch(/desistimiento|1\.000\.000/);
    expect(legacy.SPACE_LETTER_TEXT).toContain("no constituye un contrato vinculante");
  });
});
