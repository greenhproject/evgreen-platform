import { spawnSync } from "node:child_process";
import { inflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFPage } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GRID_AUTHORIZATION_DEFAULT_OPERATOR,
  GRID_AUTHORIZATION_ENGINEER,
  GRID_AUTHORIZATION_VERSION,
  type GridAuthorizationFields,
} from "../../../shared/space-grid-authorization";
import { EVGREEN_LETTER_LOGO, GHP_LETTER_LOGO } from "../letter-pdf-branding";
import { buildGridAuthorizationDefaults, generateGridAuthorizationPdf } from "./grid-authorization-pdf";

// Sin mocks de jsPDF, servicios, BD, storage ni red. Poppler lee los bytes reales por stdin.
const FIELDS: GridAuthorizationFields = {
  ownerName: "María José Gómez",
  ownerDocument: "52.123.456",
  ownerDocumentType: "C.C.",
  companyName: "Predios del Sol S.A.S.",
  companyNit: "900.123.456-7",
  city: "Bogotá",
  department: "Cundinamarca",
  address: "Carrera 12 # 34-56, local 8",
  propertyId: "50C-123456 / CHIP AAA001",
  gridOperator: GRID_AUTHORIZATION_DEFAULT_OPERATOR,
};
const ISSUED_AT = new Date("2026-12-21T17:30:00.000Z");
const POWERS = [
  "1. Retiro de sellos.",
  "2. Programación y atención de visitas técnicas.",
  "3. Entrega y radicación de documentos.",
  "4. Respuesta a requerimientos técnicos y administrativos.",
  "5. Seguimiento de factibilidades para cuentas nuevas y aumentos de carga.",
  "6. Radicación de diseños, memorias y documentos.",
];

function render(fields = FIELDS, applicantType: "NATURAL" | "JURIDICA" = "NATURAL") {
  const result = generateGridAuthorizationPdf({ fields, applicantType, code: "SPE-QA-0001", issuedAt: ISSUED_AT });
  const bytes = Buffer.from(result.base64, "base64");
  expect(result.mimeType).toBe("application/pdf");
  expect(result.fileName).toBe("autorizacion-red-SPE-QA-0001.pdf");
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  return { ...result, bytes };
}

function extract(bytes: Buffer, args: string[] = []): string {
  const result = spawnSync("pdftotext", [...args, "-", "-"], {
    input: bytes, encoding: "utf8", timeout: 10_000, maxBuffer: 4 * 1024 * 1024,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

function normalized(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function stream(page: PDFPage): string {
  const content = page.node.Contents();
  expect(content).toBeInstanceOf(PDFRawStream);
  const raw = content as PDFRawStream;
  const bytes = raw.getContents();
  return (raw.dict.get(PDFName.of("Filter"))?.toString() === "/FlateDecode" ? inflateSync(bytes) : Buffer.from(bytes)).toString("latin1");
}

function bboxPages(bytes: Buffer) {
  return [...extract(bytes, ["-bbox"]).matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)]
    .map(page => ({
      width: Number(page[1]), height: Number(page[2]),
      words: [...page[3].matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([^<]*)<\/word>/g)]
        .map(word => ({ x: Number(word[1]), y: Number(word[2]), right: Number(word[3]), bottom: Number(word[4]), text: word[5] })),
    }));
}

function assertOnlyApprovedPowers(text: string) {
  let previous = -1;
  for (const power of POWERS) {
    const at = text.indexOf(power);
    expect(at, power).toBeGreaterThan(previous);
    expect(text.split(power)).toHaveLength(2);
    previous = at;
  }
  expect(text).not.toMatch(/7\.\s/);
  expect(text).not.toMatch(/desist|pago|pagar|garant[ií]|irrevocable|suscribir contratos|ejecutar obras|poder (?:general|especial)/i);
  expect(text).toContain("La presente autorización se expide para los fines pertinentes.");
  expect(text).not.toMatch(/firmad[oa]|aceptad[oa]|aceptaci[oó]n|IP registrada|User-Agent|huella|SHA-256/i);
  expect(text).not.toContain("901.856.696-1");
}

async function assertLayout(bytes: Buffer, corporate: boolean) {
  const loaded = await PDFDocument.load(bytes);
  const pages = bboxPages(bytes);
  const unit = 72 / 25.4;
  expect(pages).toHaveLength(loaded.getPageCount());
  expect(loaded.catalog.has(PDFName.of("AcroForm"))).toBe(false);
  for (const [index, page] of pages.entries()) {
    expect(page.width).toBe(612);
    expect(page.height).toBe(792);
    for (const word of page.words) {
      expect(word.x, word.text).toBeGreaterThanOrEqual(18 * unit - 0.5);
      expect(word.right, word.text).toBeLessThanOrEqual(page.width - 18 * unit + 0.5);
      expect(word.y, word.text).toBeGreaterThanOrEqual(18 * unit - 0.5);
      expect(word.bottom, word.text).toBeLessThanOrEqual(page.height - 18 * unit + 0.5);
      // Separación entre cuerpo y aviso fuera del texto de autorización.
      expect(word.y > 248 * unit && word.y < 255 * unit, word.text).toBe(false);
    }
    const text = normalized(extract(bytes, ["-f", String(index + 1), "-l", String(index + 1)]));
    expect(text).toContain(`Página ${index + 1} de ${pages.length}`);
    expect(text).toContain(`Formato para firma · Versión ${GRID_AUTHORIZATION_VERSION}`);
    expect(page.words.filter(word => word.y > 60 * unit && word.bottom < 248 * unit).length).toBeGreaterThan(2);
    if (index > 0) expect(text).toContain("Continuación");

    const pdfPage = loaded.getPages()[index];
    const xobjects = pdfPage.node.Resources()?.lookup(PDFName.of("XObject"), PDFDict);
    expect(xobjects).toBeDefined();
    const instructions = stream(pdfPage);
    const placements = [...instructions.matchAll(/([\d.-]+) 0 0 ([\d.-]+) ([\d.-]+) ([\d.-]+) cm\s+(\/I\d+) Do/g)];
    expect(placements).toHaveLength(2);
    // Verificar las proporciones contra los PNG oficiales importados, no valores aproximados.
    for (const [logoIndex, logo] of [EVGREEN_LETTER_LOGO, GHP_LETTER_LOGO].entries()) {
      const png = Buffer.from(logo.split(",")[1], "base64");
      const originalWidth = png.readUInt32BE(16);
      const originalHeight = png.readUInt32BE(20);
      const placement = placements[logoIndex];
      const image = loaded.context.lookup(xobjects!.get(PDFName.of(placement[5].slice(1)))) as PDFRawStream;
      expect(image).toBeInstanceOf(PDFRawStream);
      expect(image.dict.lookup(PDFName.of("Width"), PDFNumber).asNumber()).toBe(originalWidth);
      expect(image.dict.lookup(PDFName.of("Height"), PDFNumber).asNumber()).toBe(originalHeight);
      const [width, height, x, y] = placement.slice(1, 5).map(Number);
      expect(width / height).toBeCloseTo(originalWidth / originalHeight, 8);
      expect(x).toBeGreaterThanOrEqual(18 * unit - 0.5);
      expect(x + width).toBeLessThanOrEqual(page.width - 18 * unit + 0.5);
      expect(page.height - y - height).toBeGreaterThanOrEqual(18 * unit - 0.5);
    }
    // No fondo coloreado ni rectángulos que tapen el texto o una firma ya existente.
    expect(instructions).not.toMatch(/\bre\s+[fF]\b/);
  }

  const signaturePageIndex = pages.findIndex(page => page.words.some(word => word.text === "Cordialmente,"));
  expect(signaturePageIndex).toBeGreaterThanOrEqual(0);
  const signaturePage = pages[signaturePageIndex];
  const cordial = signaturePage.words.find(word => word.text === "Cordialmente,")!;
  const signature = signaturePage.words.find(word => word.text === "Firma")!;
  expect(signature).toBeDefined();
  expect(signature.y - cordial.bottom).toBeGreaterThan(24 * unit);
  expect(signaturePage.words.filter(word => word.y > cordial.bottom + 1 && word.bottom < signature.y - 1)).toEqual([]);
  const signatureText = normalized(extract(bytes, ["-f", String(signaturePageIndex + 1), "-l", String(signaturePageIndex + 1)]));
  expect(signatureText).toContain("Firma");
  expect(signatureText).toContain(corporate ? "NIT" : "C.C.");
  const signatureInstructions = stream(loaded.getPages()[signaturePageIndex]);
  // Sólo los dos logos en el encabezado; ninguna imagen de firma en el espacio reservado.
  expect([...signatureInstructions.matchAll(/\/I\d+ Do/g)]).toHaveLength(2);
  const horizontalLines = [...signatureInstructions.matchAll(/([\d.-]+) ([\d.-]+) m\s+([\d.-]+) ([\d.-]+) l/g)];
  expect(horizontalLines.some(line => Math.abs(Number(line[3]) - Number(line[1]) - 76 * unit) < 0.01)).toBe(true);
}

afterEach(() => vi.useRealTimers());

describe("Valores editables de autorización de red", () => {
  it("prefiere firmante, usa postulante como respaldo y jamás inventa NIT ni predio", () => {
    const submission = {
      letterSignerName: "  Propietario real  ", letterSignerDocument: "  123456  ",
      submitterName: "Postulante", submitterDocument: "999", submitterCompany: "  Empresa S.A.S.  ",
      city: "  Bogotá ", department: " Cundinamarca ", address: " Calle local ",
      companyNit: "NO-COPIAR", propertyId: "NO-COPIAR",
    };
    expect(buildGridAuthorizationDefaults(submission)).toEqual({
      ownerName: "Propietario real", ownerDocument: "123456", ownerDocumentType: "C.C.",
      companyName: "Empresa S.A.S.", companyNit: "", city: "Bogotá", department: "Cundinamarca",
      address: "Calle local", propertyId: "", gridOperator: GRID_AUTHORIZATION_DEFAULT_OPERATOR,
    });
    expect(buildGridAuthorizationDefaults({ ...submission, letterSignerName: "  ", letterSignerDocument: null }))
      .toMatchObject({ ownerName: "Postulante", ownerDocument: "999" });
    expect(buildGridAuthorizationDefaults({ ...submission, letterSignerName: null }))
      .toMatchObject({ ownerName: "Postulante", ownerDocument: "123456" });
  });

  it("no convierte valores ausentes en datos ficticios ni muta la postulación", () => {
    const submission = Object.freeze({ letterSignerName: null, submitterDocument: undefined });
    const defaults = buildGridAuthorizationDefaults(submission);
    expect(Object.entries(defaults).filter(([key]) => !["ownerDocumentType", "gridOperator"].includes(key)).every(([, value]) => value === "")).toBe(true);
    expect(() => render(defaults)).toThrow(); // Borrador aún incompleto.
  });
});

describe("PDF real de autorización para firma en blanco", () => {
  it("incluye propietario, predio, ingeniero, matrícula y exactamente las seis gestiones para persona natural", async () => {
    const original = structuredClone(FIELDS);
    const { bytes } = render();
    const text = normalized(extract(bytes));
    expect(text).toContain("Bogotá, Cundinamarca, 21 de diciembre de 2026");
    expect(text).toContain(`Señores ${FIELDS.gridOperator}`);
    expect(text).toContain("Asunto: Autorización para trámite de solicitud de cuentas y gestiones ante ENEL COLOMBIA S.A. E.S.P.");
    expect(text).not.toContain("E.S.P..");
    expect(text).toContain(`Yo, ${FIELDS.ownerName}, identificado/a con ${FIELDS.ownerDocumentType} ${FIELDS.ownerDocument}, en calidad de propietario/a`);
    expect(text).toContain(`municipio de ${FIELDS.city}, ${FIELDS.department}, dirección ${FIELDS.address}, identificación del predio ${FIELDS.propertyId}`);
    expect(text).toContain(`autorizo al ingeniero ${GRID_AUTHORIZATION_ENGINEER.name}, C.C. ${GRID_AUTHORIZATION_ENGINEER.document}, matrícula profesional ${GRID_AUTHORIZATION_ENGINEER.registration}`);
    expect(text).toContain("de Green House Project S.A.S., NIT 901.447.678-0, línea EVGreen");
    expect(text).toContain(`en mi nombre y representación las siguientes gestiones ante ${FIELDS.gridOperator}`);
    expect(text).not.toContain(FIELDS.companyName);
    expect(text).not.toContain(FIELDS.companyNit);
    expect(text).not.toContain("representada legalmente");
    assertOnlyApprovedPowers(text);
    const last = text.slice(text.indexOf("Cordialmente,"));
    expect(last).toContain(`Firma ${FIELDS.ownerName} ${FIELDS.ownerDocumentType} ${FIELDS.ownerDocument}`);
    await assertLayout(bytes, false);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getCreationDate()?.toISOString()).toBe(ISSUED_AT.toISOString());
    expect(pdf.getAuthor()).toBe(GRID_AUTHORIZATION_ENGINEER.company);
    expect(FIELDS).toEqual(original);
  });

  it("identifica a la persona jurídica propietaria y a su representante, incluyendo empresa en firma", async () => {
    const fields = { ...FIELDS, ownerDocumentType: "C.E." as const, gridOperator: "Operador de prueba E.S.P." };
    const { bytes } = render(fields, "JURIDICA");
    const text = normalized(extract(bytes));
    expect(text).toContain(`${fields.companyName}, NIT ${fields.companyNit}, representada legalmente por ${fields.ownerName}, identificado/a con C.E. ${fields.ownerDocument}, en calidad de propietaria del predio`);
    expect(text).toContain("autoriza al ingeniero WILLIAM JAVIER LEMUS VARGAS");
    expect(text).toContain(`en su nombre y representación las siguientes gestiones ante ${fields.gridOperator}`);
    expect(text).not.toContain("Yo,");
    expect(text).not.toContain(GRID_AUTHORIZATION_DEFAULT_OPERATOR);
    expect(text.slice(text.indexOf("Cordialmente,"))).toContain(`Firma ${fields.ownerName} C.E. ${fields.ownerDocument} ${fields.companyName} · NIT ${fields.companyNit}`);
    assertOnlyApprovedPowers(text);
    await assertLayout(bytes, true);
  });

  it("admite pasaporte y departamento opcional sin comas ni valores ficticios", () => {
    const text = normalized(extract(render({ ...FIELDS, ownerDocumentType: "Pasaporte", department: "", companyName: "", companyNit: "" }).bytes));
    expect(text).toContain("Bogotá, 21 de diciembre de 2026");
    expect(text).toContain(`Pasaporte ${FIELDS.ownerDocument}`);
    expect(text).toContain(`municipio de Bogotá, dirección ${FIELDS.address}`);
    expect(text).not.toMatch(/undefined|null|No registrado|, ,/);
  });

  it("ignora aceptación, IP, firma y fecha antiguas ajenas al contrato", async () => {
    const input = {
      fields: FIELDS, applicantType: "NATURAL" as const, code: "SPE-QA-0001", issuedAt: ISSUED_AT,
      signedAt: new Date("2019-01-01T00:00:00Z"), letterSignedAt: new Date("2018-02-03T00:00:00Z"),
      acceptedAt: "2017-01-02", signerIp: "192.0.2.99", signerUserAgent: "FIRMA-ANTIGUA", signature: "data:image/png;base64,FIRMA-ANTIGUA",
      date: "1 de enero de 1900",
    };
    const bytes = Buffer.from(generateGridAuthorizationPdf(input).base64, "base64");
    const text = normalized(extract(bytes));
    expect(text).not.toMatch(/2019|2018|2017|1900|192\.0\.2\.99|FIRMA-ANTIGUA|data:image/);
    assertOnlyApprovedPowers(text);
    await assertLayout(bytes, false);
  });

  it.each([
    ["2027-01-01T04:59:59.000Z", "31 de diciembre de 2026"],
    ["2027-01-01T05:00:00.000Z", "1 de enero de 2027"],
    ["2026-06-01T04:59:59.000Z", "31 de mayo de 2026"],
    ["2026-06-01T05:00:00.000Z", "1 de junio de 2026"],
  ])("toma por defecto el reloj del servidor %s y muestra %s en Bogotá", async (now, expected) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    const result = generateGridAuthorizationPdf({ fields: FIELDS, applicantType: "NATURAL", code: "QA" });
    const bytes = Buffer.from(result.base64, "base64");
    expect(normalized(extract(bytes))).toContain(`Bogotá, Cundinamarca, ${expected}`);
    expect((await PDFDocument.load(bytes)).getCreationDate()?.toISOString()).toBe(now);
  });

  it.each(["NATURAL", "JURIDICA"] as const)("pagina todos los campos al máximo sin truncarlos y mantiene la firma intacta: %s", async applicantType => {
    const value = (key: string, max: number) => `${key}INICIO${"W".repeat(max - key.length * 2 - 9)}${key}FIN`;
    const fields: GridAuthorizationFields = {
      ownerName: value("NOMBRE", 255), ownerDocument: value("DOC", 50), ownerDocumentType: "C.C.",
      companyName: value("EMPRESA", 255), companyNit: value("NIT", 50),
      city: value("CIUDAD", 100), department: value("DPTO", 100), address: value("DIRECCION", 500),
      propertyId: value("PREDIO", 120), gridOperator: value("OPERADOR", 160),
    };
    for (const [key, max] of Object.entries({ ownerName: 255, ownerDocument: 50, companyName: 255, companyNit: 50, city: 100, department: 100, address: 500, propertyId: 120, gridOperator: 160 })) {
      expect(fields[key as keyof GridAuthorizationFields]).toHaveLength(max);
    }
    const { bytes } = render(fields, applicantType);
    // -raw conserva el orden del stream; excluir cabecera/pie antes de unir palabras partidas.
    const raw = extract(bytes, ["-raw"])
      .replace(/Green House Project S\.A\.S\. \| NIT 901\.447\.678-0/g, "")
      .replace(/Autorización para trámite ante operador de red · Continuación/g, "")
      .replace(/Formato para firma · Versión [\d.-]+/g, "")
      .replace(/Página \d+ de \d+/g, "");
    const compact = raw.replace(/\s+/g, "");
    for (const [key, field] of Object.entries(fields)) {
      if (applicantType === "NATURAL" && ["companyName", "companyNit"].includes(key)) continue;
      expect(compact, `Campo íntegro ${key}`).toContain(field.replace(/\s+/g, ""));
    }
    expect(raw).not.toMatch(/…|\.\.\./);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    await assertLayout(bytes, applicantType === "JURIDICA");
    const signaturePage = raw.split("\f").find(page => page.includes("Cordialmente,"))!;
    const signature = signaturePage.replace(/\s+/g, "");
    expect(signature).toContain(fields.ownerName);
    expect(signature).toContain(fields.ownerDocument);
    if (applicantType === "JURIDICA") {
      expect(signature).toContain(fields.companyName);
      expect(signature).toContain(fields.companyNit);
    }
  });

  it("normaliza con el validador compartido sin alterar el objeto recibido y sanea el nombre del archivo", () => {
    const fields = { ...FIELDS, ownerName: `  ${FIELDS.ownerName}  ` };
    const result = generateGridAuthorizationPdf({ fields, applicantType: "NATURAL", code: "../../Predio Á/\r\n<QA>", issuedAt: ISSUED_AT });
    expect(result.fileName).toBe("autorizacion-red-Predio-A-QA.pdf");
    expect(normalized(extract(Buffer.from(result.base64, "base64")))).toContain(`Yo, ${FIELDS.ownerName},`);
    expect(fields.ownerName).toBe(`  ${FIELDS.ownerName}  `);
    expect(generateGridAuthorizationPdf({ fields: FIELDS, applicantType: "NATURAL", code: "", issuedAt: ISSUED_AT }).fileName).toBe("autorizacion-red-formato.pdf");
  });
});

describe("Validación previa a la generación", () => {
  it.each(["ownerName", "ownerDocument", "city", "address", "propertyId", "gridOperator"] as const)("rechaza dato obligatorio ausente o vacío: %s", field => {
    for (const missing of [undefined, "", "  "]) {
      expect(() => render({ ...FIELDS, [field]: missing } as GridAuthorizationFields)).toThrow();
    }
  });

  it.each(["companyName", "companyNit"] as const)("exige %s para la persona jurídica", field => {
    expect(() => render({ ...FIELDS, [field]: "" }, "JURIDICA")).toThrow(/razón social y el NIT/);
  });

  it.each(["\u0000", "\n", "\r", "\t", "\u001f", "\u007f"])("rechaza caracteres de control internos y en extremos (%j)", control => {
    for (const field of Object.keys(FIELDS).filter(key => key !== "ownerDocumentType")) {
      for (const value of [`A${control}B`, `${control}A`, `A${control}`]) {
        expect(() => render({ ...FIELDS, [field]: value })).toThrow(/control/);
      }
    }
  });

  it.each(Object.entries({ ownerName: 255, ownerDocument: 50, companyName: 255, companyNit: 50, city: 100, department: 100, address: 500, propertyId: 120, gridOperator: 160 }))("rechaza longitudes superiores al contrato: %s", (field, max) => {
    expect(() => render({ ...FIELDS, [field]: "X".repeat(max + 1) })).toThrow();
  });

  it("rechaza tipos, campos extra y fecha del cliente introducida dentro de fields", () => {
    for (const invalid of [null, {}, { ...FIELDS, ownerDocumentType: "NIT" }, { ...FIELDS, city: 123 }, { ...FIELDS, issuedAt: "1900-01-01" }, { ...FIELDS, date: "1900-01-01" }]) {
      expect(() => render(invalid as GridAuthorizationFields)).toThrow();
    }
    expect(() => generateGridAuthorizationPdf({ fields: FIELDS, applicantType: "OTRA" as "NATURAL", code: "QA" })).toThrow(/tipo de solicitante/);
  });

  it.each([new Date("invalid"), "2026-12-21", null, 0])("rechaza fecha de emisión inválida en runtime (%s)", issuedAt => {
    expect(() => generateGridAuthorizationPdf({ fields: FIELDS, applicantType: "NATURAL", code: "QA", issuedAt: issuedAt as Date })).toThrow(/fecha de emisión/);
  });
});
