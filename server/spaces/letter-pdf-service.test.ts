import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { inflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  SPACE_LETTER_VERSION,
  SPACE_LETTER_TITLE,
  SPACE_LETTER_INTRO,
  SPACE_LETTER_DECLARATION,
  SPACE_LETTER_ALLY_TERMS,
  SPACE_LETTER_EVGREEN_TERMS,
  SPACE_LETTER_LEGAL_NOTE,
  SPACE_LETTER_ACCEPTANCE,
  SPACE_LETTER_RECONSTRUCTION_NOTICE,
  SPACE_LETTER_WITHDRAWAL_CLAUSE,
} from "../../shared/space-letter-content";
import * as legacyLetter from "../../shared/space-letter-content-legacy";
import {
  generateCompleteRecordedLetterPdf,
  generateLetterAcceptanceEvidencePdf,
  generateSignedLetterPdf,
  type LetterPdfData,
} from "./letter-pdf-service";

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
const canonical = [
  SPACE_LETTER_TITLE, SPACE_LETTER_INTRO, SPACE_LETTER_DECLARATION,
  ...SPACE_LETTER_ALLY_TERMS, "EVGreen se compromete a:", ...SPACE_LETTER_EVGREEN_TERMS,
  SPACE_LETTER_LEGAL_NOTE, SPACE_LETTER_ACCEPTANCE,
];
const legacyCanonical = [
  legacyLetter.SPACE_LETTER_TITLE, legacyLetter.SPACE_LETTER_INTRO, legacyLetter.SPACE_LETTER_DECLARATION,
  ...legacyLetter.SPACE_LETTER_ALLY_TERMS, "EVGreen se compromete a:", ...legacyLetter.SPACE_LETTER_EVGREEN_TERMS,
  legacyLetter.SPACE_LETTER_LEGAL_NOTE, legacyLetter.SPACE_LETTER_ACCEPTANCE,
];

function extracted(pdf: Buffer, args: string[] = []): string {
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  const result = spawnSync("pdftotext", [...args, "-", "-"], { input: pdf, encoding: "utf8", timeout: 10_000 });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

function text(pdf: Buffer): string {
  return extracted(pdf).replace(/\s+/g, " ").trim();
}

function originalDataHash(data = sample): string {
  return createHash("sha256")
    .update(`${data.code}|${data.signerName}|${data.signerDocument}|${data.signedAt.toISOString()}|${data.signerIp}`)
    .digest("hex");
}

function assertFullTerms(contents: string, expectedTerms: readonly string[]): void {
  let cursor = 0;
  for (const term of expectedTerms) {
    const position = contents.indexOf(term, cursor);
    expect(position, `Falta texto íntegro o está fuera de orden: ${term}`).toBeGreaterThanOrEqual(cursor);
    cursor = position + term.length;
    expect(contents.split(term).length - 1, `Texto duplicado: ${term}`).toBe(1);
  }
}

function assertNoExtraPowers(contents: string): void {
  for (const forbidden of [
    "901.856.696-1", "sociedad filial", "EVGreen S.A.S.", "firma digital certificada",
    "FIRMADO DIGITALMENTE", "poder especial", "poder general", "mandato irrevocable",
    "representar ante", "operador de red", "ejecutar obras", "autoriza obras",
  ]) expect(contents.toLowerCase()).not.toContain(forbidden.toLowerCase());
}

function assertNoHistoricalWarnings(contents: string): void {
  expect(contents).not.toContain(legacyLetter.SPACE_LETTER_RECONSTRUCTION_NOTICE);
  for (const forbidden of [
    "copia reconstruida", "carta reconstruida", "no constituye una nueva", "no genera una nueva",
    "no es una nueva aceptación", "nueva firma", "nueva aceptación", "no modifica",
    "no reemplaza el PDF original", "no se dispone", "huella original", "SHA-256",
    "no constituyen un snapshot", "Emisión de esta copia", "Emisión de la copia",
    "Registro conservado y contexto",
  ]) expect(contents.toLowerCase()).not.toContain(forbidden.toLowerCase());
}

function assertNoCurrentWithdrawal(contents: string): void {
  expect(contents).not.toMatch(/desist|1[.,]000[.,]000|mill[oó]n/i);
  expect(contents).not.toContain(SPACE_LETTER_VERSION);
  for (const currentOnly of [SPACE_LETTER_ALLY_TERMS[3], SPACE_LETTER_WITHDRAWAL_CLAUSE, SPACE_LETTER_LEGAL_NOTE, SPACE_LETTER_ACCEPTANCE]) {
    expect(contents).not.toContain(currentOnly);
  }
}

/** Inspección del PDF real, no mocks de dibujo: texto y coordenadas de Poppler. */
async function assertLayout(pdf: Buffer, expectedPages?: number): Promise<void> {
  const loaded = await PDFDocument.load(pdf);
  const boxes = extracted(pdf, ["-bbox"]);
  const pages = [...boxes.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)];
  expect(pages.length).toBe(loaded.getPageCount());
  if (expectedPages !== undefined) expect(pages.length).toBe(expectedPages);
  for (const [index, page] of pages.entries()) {
    const width = Number(page[1]);
    const height = Number(page[2]);
    expect(width).toBe(612);
    expect(height).toBe(792);
    const words = [...page[3].matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([^<]*)<\/word>/g)];
    // No hojas vacías, ni páginas que sólo contengan cabecera/pie.
    expect(words.filter(w => Number(w[2]) > 130 && Number(w[4]) < 710).length).toBeGreaterThan(3);
    for (const word of words) {
      expect(Number(word[1]), `Margen izquierdo página ${index + 1}: ${word[5]}`).toBeGreaterThanOrEqual(50);
      expect(Number(word[3]), `Margen derecho página ${index + 1}: ${word[5]}`).toBeLessThanOrEqual(width - 50);
      expect(Number(word[2])).toBeGreaterThanOrEqual(24);
      expect(Number(word[4])).toBeLessThanOrEqual(height - 14);
      // Franja reservada entre último renglón del cuerpo y pie: sin texto.
      expect(Number(word[2]) >= 713 && Number(word[2]) < 731).toBe(false);
    }
    if (index > 0) expect(page[3]).toContain("Continuación");
    const pageText = extracted(pdf, ["-f", String(index + 1), "-l", String(index + 1)]).replace(/\s+/g, " ");
    expect(pageText).toContain(`Página ${index + 1} de ${pages.length}`);

    // Ambos logos como XObjects de imagen e instrucciones Do en cada página.
    const pdfPage = loaded.getPages()[index];
    const resources = pdfPage.node.Resources();
    const xobjects = resources?.lookup(PDFName.of("XObject"), PDFDict);
    expect(xobjects).toBeDefined();
    const images = xobjects!.entries().filter(([, ref]) => {
      const stream = loaded.context.lookup(ref);
      return stream instanceof PDFRawStream && stream.dict.get(PDFName.of("Subtype"))?.toString() === "/Image";
    });
    expect(images.length).toBeGreaterThanOrEqual(2);
    // El primer XObject es el logo EVGreen horizontal oficial (7320 × 2645), reducido proporcionalmente.
    const evgreenImage = loaded.context.lookup(images[0][1]) as PDFRawStream;
    const imageWidth = evgreenImage.dict.lookup(PDFName.of("Width"), PDFNumber).asNumber();
    const imageHeight = evgreenImage.dict.lookup(PDFName.of("Height"), PDFNumber).asNumber();
    expect(imageWidth / imageHeight).toBeCloseTo(7320 / 2645, 2);
    const content = loaded.context.lookup(pdfPage.node.get(PDFName.of("Contents"))!);
    expect(content).toBeInstanceOf(PDFRawStream);
    const stream = content as PDFRawStream;
    const bytes = stream.getContents();
    const instructions = (stream.dict.get(PDFName.of("Filter"))?.toString() === "/FlateDecode"
      ? inflateSync(bytes) : Buffer.from(bytes)).toString("latin1");
    for (const [name] of images.slice(0, 2)) expect(instructions).toContain(`${name.toString()} Do`);
    const evgreenPlacement = instructions.match(new RegExp(`([\\d.-]+) 0 0 ([\\d.-]+) ([\\d.-]+) ([\\d.-]+) cm\\s+${images[0][0].toString()} Do`));
    expect(evgreenPlacement).not.toBeNull();
    expect(Number(evgreenPlacement![1])).toBeCloseTo(49 * 72 / 25.4, 2);
    expect(Number(evgreenPlacement![1]) / Number(evgreenPlacement![2])).toBeCloseTo(7320 / 2645, 2);
  }
}

describe("PDF íntegro de carta y aceptación histórica, sin BD, storage ni red", () => {
  it("incluye todos los términos exactos y la aceptación en orden, dos páginas y ambos logos oficiales", async () => {
    const pdf = generateSignedLetterPdf(sample);
    const contents = text(pdf);
    expect(SPACE_LETTER_VERSION).toBe("2026-12-17.1");
    expect(SPACE_LETTER_ALLY_TERMS).toHaveLength(5);
    expect(SPACE_LETTER_ALLY_TERMS[4]).toBe(SPACE_LETTER_WITHDRAWAL_CLAUSE);
    assertFullTerms(contents, canonical);
    expect(contents).toContain(`Versión del texto: ${SPACE_LETTER_VERSION}`);
    expect(contents).not.toContain(legacyLetter.SPACE_LETTER_VERSION);
    expect(contents).not.toContain(legacyLetter.SPACE_LETTER_ALLY_TERMS[3]);
    expect(contents).not.toContain(legacyLetter.SPACE_LETTER_LEGAL_NOTE);
    expect(contents).not.toContain(legacyLetter.SPACE_LETTER_ACCEPTANCE);
    expect(contents).not.toContain(SPACE_LETTER_RECONSTRUCTION_NOTICE);
    expect(contents).toContain("Aceptación electrónica registrada");
    expect(contents).toContain("Green House Project | NIT 901.447.678-0");
    expect(contents).toContain("EVGreen, línea de negocio");
    assertNoExtraPowers(contents);
    await assertLayout(pdf, 2);
  });

  it("preserva todos los datos originales, fecha Bogotá/UTC y metadatos del PDF", async () => {
    const original = structuredClone(sample);
    const pdf = generateSignedLetterPdf(sample);
    const contents = text(pdf);
    for (const value of Object.values(sample)) {
      if (typeof value === "string") expect(contents).toContain(value);
    }
    expect(contents).toContain("Aceptación original · Bogotá: 18/08/2026, 11:00:00 (America/Bogota, UTC-05:00)");
    expect(contents).toContain(`Aceptación original · UTC: ${sample.signedAt.toISOString()}`);
    expect(contents).not.toContain("Emisión de esta copia");
    const loaded = await PDFDocument.load(pdf);
    expect(loaded.getCreationDate()?.toISOString()).toBe(sample.signedAt.toISOString());
    expect(loaded.getTitle()).toBe(SPACE_LETTER_TITLE);
    expect(loaded.getAuthor()).toBe("Green House Project");
    expect(loaded.getSubject()).toBe(`Carta completa y datos de aceptación | Versión ${SPACE_LETTER_VERSION}`);
    expect(loaded.getCreator()).toBe("EVGreen | Green House Project");
    expect(sample).toEqual(original);
  });

  it("identifica la antigua fórmula sólo como huella de datos, nunca como huella del archivo", () => {
    const contents = text(generateSignedLetterPdf(sample));
    expect(contents).toContain("Huella de datos de aceptación");
    expect(contents).toContain(`SHA-256: ${originalDataHash()}`);
    expect(contents).toContain("no al archivo PDF ni a la totalidad de su contenido");
    expect(contents).not.toContain("Verificación de integridad del documento");
    expect(contents).not.toContain("Huella del PDF");
  });

  it("genera la carta completa histórica sin avisos y separa la generación de la aceptación original", async () => {
    const original = structuredClone(sample);
    const pdf = generateCompleteRecordedLetterPdf(sample, issuedAt);
    const contents = text(pdf);
    expect(legacyLetter.SPACE_LETTER_VERSION).toBe("2026-12-10.2");
    expect(legacyLetter.SPACE_LETTER_ALLY_TERMS).toHaveLength(4);
    assertFullTerms(contents, legacyCanonical);
    assertNoHistoricalWarnings(contents);
    assertNoCurrentWithdrawal(contents);
    expect(contents).toContain(`Texto de referencia: ${legacyLetter.SPACE_LETTER_VERSION}`);
    expect(contents).not.toContain(`Versión del texto: ${legacyLetter.SPACE_LETTER_VERSION}`);
    expect(contents).toContain("Fórmula de aceptación:");
    expect(contents).toContain("Aceptación original · Bogotá: 18/08/2026, 11:00:00 (America/Bogota, UTC-05:00)");
    expect(contents).toContain(`Aceptación original · UTC: ${sample.signedAt.toISOString()}`);
    expect(contents).not.toContain(`Aceptación original · UTC: ${issuedAt.toISOString()}`);
    expect(contents).toContain("Generación del documento");
    expect(contents).toContain("Fecha de generación del documento · Bogotá: 10/12/2026, 11:45:00 (America/Bogota, UTC-05:00)");
    expect(contents).toContain(`Fecha de generación del documento · UTC: ${issuedAt.toISOString()}`);
    expect(contents).toContain("Datos del espacio · Expediente actual");
    expect(contents).not.toContain("Datos del espacio postulado");
    for (const value of Object.values(sample)) {
      if (typeof value === "string") expect(contents).toContain(value);
    }
    expect(contents).not.toContain(originalDataHash());
    assertNoExtraPowers(contents);
    const loaded = await PDFDocument.load(pdf);
    expect(loaded.getCreationDate()?.toISOString()).toBe(issuedAt.toISOString());
    expect(loaded.getTitle()).toBe(legacyLetter.SPACE_LETTER_TITLE);
    expect(loaded.getAuthor()).toBe(legacyLetter.SPACE_LETTER_ISSUER.name);
    expect(loaded.getSubject()).toBe(`Carta completa desde aceptación registrada | Referencia del texto ${legacyLetter.SPACE_LETTER_VERSION}`);
    expect(loaded.getCreator()).toBe(`${legacyLetter.SPACE_LETTER_ISSUER.businessLine} | ${legacyLetter.SPACE_LETTER_ISSUER.name}`);
    expect(loaded.getKeywords()).toBe("registro conservado, aceptación registrada");
    expect([loaded.getTitle(), loaded.getSubject(), loaded.getAuthor(), loaded.getCreator(), loaded.getKeywords()].join("\n"))
      .not.toMatch(/2026-12-17\.1|desist|1[.,]000[.,]000|mill[oó]n/i);
    expect(sample).toEqual(original);
    await assertLayout(pdf, 2);
  });

  it("conserva los textos históricos literales sin introducir desistimiento ni un millón en el PDF real", () => {
    const contents = text(generateCompleteRecordedLetterPdf(sample, issuedAt));
    for (const historicalText of [
      "Autorizo a EVGreen a realizar los estudios técnicos necesarios para evaluar la viabilidad de instalación de cargadores de vehículos eléctricos en mi espacio.",
      "Autorizo la publicación de la información del espacio en la plataforma de inversión de EVGreen para atraer capital que financie la instalación.",
      "Me comprometo a facilitar el acceso al espacio para las visitas técnicas y la eventual instalación de los equipos.",
      "Entiendo que esta carta de intención no constituye un contrato vinculante, sino una manifestación de interés mutuo que será formalizada mediante un contrato específico una vez se asegure el financiamiento.",
      "Esta carta de intención es un documento preliminar que expresa la voluntad de las partes. Los términos definitivos serán establecidos en un contrato formal que será negociado y firmado por ambas partes antes de cualquier instalación.",
      "He leído y acepto los términos de la carta de intención. Confirmo que tengo la autoridad para firmar este documento en representación del espacio postulado.",
    ]) {
      expect(contents).toContain(historicalText);
      expect(contents.split(historicalText)).toHaveLength(2);
    }
    assertNoCurrentWithdrawal(contents);
  });

  it("mantiene título, fórmula, anexo y pies históricos limpios en todas las páginas", () => {
    const pdf = generateCompleteRecordedLetterPdf(sample, issuedAt);
    const first = extracted(pdf, ["-f", "1", "-l", "1"]).replace(/\s+/g, " ");
    const annex = extracted(pdf, ["-f", "2"]).replace(/\s+/g, " ");
    expect(first).toContain(legacyLetter.SPACE_LETTER_TITLE);
    expect(first).toContain(`Texto de referencia: ${legacyLetter.SPACE_LETTER_VERSION}`);
    expect(first).toContain(`Fórmula de aceptación: ${legacyLetter.SPACE_LETTER_ACCEPTANCE}`);
    expect(first).toContain(legacyLetter.SPACE_LETTER_ACCEPTANCE);
    expect(annex).toContain("Carta de intención | Continuación");
    expect(annex).toContain("Anexo · Datos de la aceptación");
    expect(annex).toContain("Aceptación electrónica registrada");
    for (const page of [first, annex]) {
      assertNoHistoricalWarnings(page);
      assertNoCurrentWithdrawal(page);
    }
    const pages = [...extracted(pdf, ["-bbox"]).matchAll(/<page width="[\d.]+" height="[\d.]+">([\s\S]*?)<\/page>/g)];
    for (const [index, page] of pages.entries()) {
      const footer = [...page[1].matchAll(/<word xMin="[\d.-]+" yMin="([\d.-]+)" xMax="[\d.-]+" yMax="[\d.-]+">([^<]*)<\/word>/g)]
        .filter(word => Number(word[1]) > 740).map(word => word[2]).join(" ");
      expect(footer).toBe(`EVGreen | Green House Project | NIT 901.447.678-0 Página ${index + 1} de ${pages.length}`);
    }
  });

  it.each(["signed", "reconstructed"] as const)("conserva nombres, dirección y navegador largos en %s sin recortar ni invadir márgenes", async mode => {
    const data = {
      ...sample,
      signerName: "María " + "Apellido compuesto ".repeat(20) + "FIN-NOMBRE-FIRMANTE",
      submitterName: "Representante " + "Entidad sintética ".repeat(20) + "FIN-POSTULANTE",
      spaceName: "Espacio " + "comercial extenso ".repeat(16) + "FIN-ESPACIO",
      address: "Dirección " + "Interior y referencia de acceso ".repeat(20) + "FIN-DIRECCION",
      signerUserAgent: "Browser original / " + "detail ".repeat(100) + "END-OF-RECORDED-AGENT",
    };
    const pdf = mode === "signed" ? generateSignedLetterPdf(data) : generateCompleteRecordedLetterPdf(data, issuedAt);
    const contents = text(pdf);
    for (const value of [data.signerName, data.submitterName, data.spaceName, data.address, data.signerUserAgent]) {
      expect(contents).toContain(value);
    }
    expect(contents).not.toContain("...");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(2);
    await assertLayout(pdf);
  });

  it("pagina un navegador muy largo incluso sin espacios y preserva cada carácter", async () => {
    const signerUserAgent = "START-UA-" + "AbCd1234567890".repeat(500) + "-END-UA";
    const pdf = generateCompleteRecordedLetterPdf({ ...sample, signerUserAgent }, issuedAt);
    // Elimina cabeceras/pies por coordenada, no por contenido del UA.
    const words = [...extracted(pdf, ["-bbox"]).matchAll(/<word xMin="[\d.-]+" yMin="([\d.-]+)" xMax="[\d.-]+" yMax="([\d.-]+)">([^<]*)<\/word>/g)];
    const body = words.filter(word => Number(word[1]) > 130 && Number(word[2]) < 713).map(word => word[3]).join("");
    expect(body).toContain(signerUserAgent);
    await assertLayout(pdf);
  });

  it("pagina la carta histórica con UA extenso habitual sin avisos ni hojas vacías", async () => {
    const signerUserAgent = "Browser original / " + "detail ".repeat(100) + "END-OF-RECORDED-AGENT";
    const pdf = generateCompleteRecordedLetterPdf({ ...sample, signerUserAgent }, issuedAt);
    expect(text(pdf)).toContain(signerUserAgent);
    assertNoHistoricalWarnings(text(pdf));
    await assertLayout(pdf);
  });

  it.each([
    ["carta nueva", (data: LetterPdfData) => generateSignedLetterPdf(data)],
    ["carta reconstruida", (data: LetterPdfData) => generateCompleteRecordedLetterPdf(data, issuedAt)],
    ["evidencia anterior", (data: LetterPdfData) => generateLetterAcceptanceEvidencePdf(data, issuedAt)],
  ] as const)("no sustituye IP o navegador ausentes con los de quien descarga: %s", (_, generate) => {
    const contents = text(generate({ ...sample, signerIp: "", signerUserAgent: "" }));
    expect(contents).toContain("IP registrada: No registrado");
    expect(contents).toContain("Navegador registrado (User-Agent): No registrado");
    expect(contents).not.toContain("unknown");
  });

  it("conserva API anterior de evidencia sin inventar cláusulas, hash ni contexto del sitio", async () => {
    const pdf = generateLetterAcceptanceEvidencePdf(sample, issuedAt);
    const contents = text(pdf);
    expect(contents).toContain("Copia de constancia de aceptación");
    expect(contents).toContain("Emitida desde el registro de firma conservado; no reemplaza el PDF original.");
    expect(contents).toContain("no el contenido de la carta original");
    expect(contents).toContain("no constituye una nueva firma ni modifica la aceptación registrada");
    for (const value of [sample.code, sample.signerName, sample.signerDocument, sample.signerIp, sample.signerUserAgent]) {
      expect(contents).toContain(value);
    }
    for (const forbidden of ["FIRMADO DIGITALMENTE", "SHA-256:", "Autorizo a EVGreen", sample.spaceName,
      sample.address, sample.submitterName, sample.submitterEmail, sample.submitterPhone]) {
      expect(contents).not.toContain(forbidden);
    }
    expect(contents).toContain(`Aceptación original · UTC: ${sample.signedAt.toISOString()}`);
    expect(contents).toContain(`Emisión de esta copia · UTC: ${issuedAt.toISOString()}`);
    expect((await PDFDocument.load(pdf)).getCreationDate()?.toISOString()).toBe(issuedAt.toISOString());
    await assertLayout(pdf, 1);
  });

  it("evidencia compatible conserva UA largo con encabezados y sin hojas vacías", async () => {
    const signerUserAgent = "Browser original / " + "detail ".repeat(100) + "END-OF-RECORDED-AGENT";
    const pdf = generateLetterAcceptanceEvidencePdf({ ...sample, signerUserAgent }, issuedAt);
    expect(text(pdf)).toContain(signerUserAgent);
    await assertLayout(pdf, 1);
  });

  it("rechaza fechas inválidas en todas las APIs sin aparentar otra fecha de aceptación", () => {
    for (const signedAt of [new Date("invalid"), undefined, "2026-08-18"] as unknown as Date[]) {
      const data = { ...sample, signedAt };
      expect(() => generateSignedLetterPdf(data)).toThrow("fecha de aceptación");
      expect(() => generateCompleteRecordedLetterPdf(data, issuedAt)).toThrow("fecha de aceptación");
      expect(() => generateLetterAcceptanceEvidencePdf(data, issuedAt)).toThrow("fecha de aceptación");
    }
    for (const date of [new Date("invalid"), null] as unknown as Date[]) {
      expect(() => generateCompleteRecordedLetterPdf(sample, date)).toThrow("fecha de emisión");
      expect(() => generateLetterAcceptanceEvidencePdf(sample, date)).toThrow("fecha de emisión");
    }
  });
});
