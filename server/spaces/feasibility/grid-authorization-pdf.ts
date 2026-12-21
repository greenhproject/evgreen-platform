/** Formato para firma manuscrita; generación local sin BD, red ni aceptación previa. */
import { jsPDF } from "jspdf";
import {
  GRID_AUTHORIZATION_DEFAULT_OPERATOR,
  GRID_AUTHORIZATION_ENGINEER,
  GRID_AUTHORIZATION_VERSION,
  validateGridAuthorizationFields,
  type GridAuthorizationFields,
} from "../../../shared/space-grid-authorization";
import { EVGREEN_LETTER_LOGO, GHP_LETTER_LOGO } from "../letter-pdf-branding";

type SubmissionDefaults = {
  letterSignerName?: string | null;
  letterSignerDocument?: string | null;
  submitterName?: string | null;
  submitterDocument?: string | null;
  submitterCompany?: string | null;
  city?: string | null;
  department?: string | null;
  address?: string | null;
};

/** Borrador editable: NIT y predio quedan vacíos hasta que el propietario los complete. */
export function buildGridAuthorizationDefaults(submission: SubmissionDefaults): GridAuthorizationFields {
  const clean = (value?: string | null) => value?.trim() ?? "";
  return {
    ownerName: clean(submission.letterSignerName) || clean(submission.submitterName),
    ownerDocument: clean(submission.letterSignerDocument) || clean(submission.submitterDocument),
    ownerDocumentType: "C.C.",
    companyName: clean(submission.submitterCompany),
    companyNit: "",
    city: clean(submission.city),
    department: clean(submission.department),
    address: clean(submission.address),
    propertyId: "",
    gridOperator: GRID_AUTHORIZATION_DEFAULT_OPERATOR,
  };
}

type GridAuthorizationPdfInput = {
  fields: GridAuthorizationFields;
  applicantType: "NATURAL" | "JURIDICA";
  code: string;
  /** Sólo reloj del servidor (o fecha inyectada por pruebas); nunca mapear desde el cliente. */
  issuedAt?: Date;
};

type GridAuthorizationPdf = {
  base64: string;
  fileName: string;
  mimeType: "application/pdf";
};

const TITLE = "Autorización para trámite de solicitud de cuentas y gestiones";
const POWERS = [
  "1. Retiro de sellos.",
  "2. Programación y atención de visitas técnicas.",
  "3. Entrega y radicación de documentos.",
  "4. Respuesta a requerimientos técnicos y administrativos.",
  "5. Seguimiento de factibilidades para cuentas nuevas y aumentos de carga.",
  "6. Radicación de diseños, memorias y documentos.",
] as const;

/** Reserva márgenes de 18 mm, encabezado/pie y bloque indivisible de firma. */
class AuthorizationLayout {
  readonly doc = new jsPDF({ unit: "mm", format: "letter", orientation: "portrait" });
  readonly margin = 18;
  readonly width = this.doc.internal.pageSize.getWidth();
  readonly height = this.doc.internal.pageSize.getHeight();
  readonly contentWidth = this.width - this.margin * 2 - 2;
  readonly bottom = this.height - 32;
  readonly leading = 4.9;
  y = 52;

  constructor(issuedAt: Date) {
    const engineer = GRID_AUTHORIZATION_ENGINEER;
    this.doc.setProperties({
      title: TITLE,
      subject: `Formato para firma · Versión ${GRID_AUTHORIZATION_VERSION}`,
      author: engineer.company,
      creator: `${engineer.businessLine} | ${engineer.company}`,
    });
    this.doc.setCreationDate(issuedAt);
    this.header(false);
  }

  private font(bold = false, size = 10.5): void {
    this.doc.setFont("helvetica", bold ? "bold" : "normal");
    this.doc.setFontSize(size);
    this.doc.setTextColor(35, 40, 45);
  }

  private logo(data: string, x: number, y: number, width: number, alias: string): void {
    const image = this.doc.getImageProperties(data);
    this.doc.addImage(data, "PNG", x, y, width, width * image.height / image.width, alias, "FAST");
  }

  private header(continuation: boolean): void {
    const { doc, margin, width } = this;
    // Fondo blanco por defecto; dimensiones obtenidas del PNG, no estiradas.
    this.logo(EVGREEN_LETTER_LOGO, margin, margin, 49, "evgreen-authorization");
    this.logo(GHP_LETTER_LOGO, width - margin - 59, margin + 1, 59, "ghp-authorization");
    this.font(false, 8.5);
    doc.text(`${GRID_AUTHORIZATION_ENGINEER.company} | NIT ${GRID_AUTHORIZATION_ENGINEER.nit}`, width - margin - 1, 34, { align: "right" });
    doc.setDrawColor(190, 195, 195);
    doc.setLineWidth(0.3);
    doc.line(margin, 43, width - margin, 43);
    this.y = 52;
    if (continuation) {
      this.font(false, 8.5);
      doc.text("Autorización para trámite ante operador de red · Continuación", margin, this.y);
      this.y += 8;
    }
  }

  private ensure(height: number): void {
    if (this.y + height <= this.bottom) return;
    this.doc.addPage();
    this.header(true);
  }

  private lines(text: string, bold = false): string[] {
    this.font(bold);
    return this.doc.splitTextToSize(text, this.contentWidth) as string[];
  }

  paragraph(text: string, options: { bold?: boolean; after?: number; keep?: boolean } = {}): void {
    const lines = this.lines(text, options.bold);
    if (options.keep) this.ensure(lines.length * this.leading);
    for (const line of lines) {
      this.ensure(this.leading);
      this.font(options.bold);
      this.doc.text(line, this.margin, this.y);
      this.y += this.leading;
    }
    this.y += options.after ?? 3;
  }

  signature(fields: GridAuthorizationFields, corporate: boolean): void {
    const blocks = [
      { lines: this.lines(fields.ownerName, true), bold: true },
      { lines: this.lines(`${fields.ownerDocumentType} ${fields.ownerDocument}`), bold: false },
      ...(corporate ? [{ lines: this.lines(`${fields.companyName} · NIT ${fields.companyNit}`), bold: false }] : []),
    ];
    const lineCount = blocks.reduce((sum, block) => sum + block.lines.length, 0);
    // Cordialmente, espacio manuscrito y todos los datos permanecen en la misma página.
    this.ensure(39 + lineCount * this.leading);
    this.font();
    this.doc.text("Cordialmente,", this.margin, this.y);
    this.y += 26;
    this.doc.setDrawColor(100, 105, 105);
    this.doc.setLineWidth(0.25);
    this.doc.line(this.margin, this.y, this.margin + 76, this.y);
    this.font(false, 9);
    this.doc.text("Firma", this.margin, this.y + 5);
    this.y += 13;
    for (const block of blocks) {
      this.font(block.bold);
      for (const line of block.lines) {
        this.doc.text(line, this.margin, this.y);
        this.y += this.leading;
      }
    }
  }

  finish(): string {
    const pages = this.doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      this.doc.setPage(page);
      this.font(false, 8);
      this.doc.setTextColor(95, 100, 105);
      this.doc.text(`Formato para firma · Versión ${GRID_AUTHORIZATION_VERSION}`, this.margin, this.height - 20);
      this.doc.text(`Página ${page} de ${pages}`, this.width - this.margin - 1, this.height - 20, { align: "right" });
    }
    return Buffer.from(this.doc.output("arraybuffer")).toString("base64");
  }
}

export function generateGridAuthorizationPdf({
  fields: rawFields,
  applicantType,
  code,
  issuedAt = new Date(),
}: GridAuthorizationPdfInput): GridAuthorizationPdf {
  if (applicantType !== "NATURAL" && applicantType !== "JURIDICA") {
    throw new Error("El tipo de solicitante no es válido.");
  }
  // Revisar antes de trim(): tampoco se admiten controles en los extremos del dato.
  if (rawFields && Object.values(rawFields).some(value => typeof value === "string" && /[\u0000-\u001f\u007f]/.test(value))) {
    throw new Error("No se permiten saltos de línea ni caracteres de control.");
  }
  const fields = validateGridAuthorizationFields(rawFields, applicantType);
  if (!(issuedAt instanceof Date) || !Number.isFinite(issuedAt.getTime())) {
    throw new Error("La fecha de emisión no es válida.");
  }
  const date = new Intl.DateTimeFormat("es-CO", {
    day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota",
  }).format(issuedAt);
  const layout = new AuthorizationLayout(issuedAt);
  layout.paragraph([fields.city, fields.department, date].filter(Boolean).join(", "), { after: 7 });
  layout.paragraph("Señores", { after: 0 });
  layout.paragraph(fields.gridOperator, { bold: true, after: 6 });
  layout.paragraph(`Asunto: ${TITLE} ante ${fields.gridOperator.replace(/\.+$/, "")}.`, { bold: true, after: 6 });

  const corporate = applicantType === "JURIDICA";
  const identity = `${fields.ownerName}, identificado/a con ${fields.ownerDocumentType} ${fields.ownerDocument}`;
  const owner = corporate
    ? `${fields.companyName}, NIT ${fields.companyNit}, representada legalmente por ${identity}, en calidad de propietaria`
    : `Yo, ${identity}, en calidad de propietario/a`;
  const location = [fields.city, fields.department].filter(Boolean).join(", ");
  const engineer = GRID_AUTHORIZATION_ENGINEER;
  layout.paragraph(`${owner} del predio ubicado en el municipio de ${location}, dirección ${fields.address}, identificación del predio ${fields.propertyId}, ${corporate ? "autoriza" : "autorizo"} al ingeniero ${engineer.name}, C.C. ${engineer.document}, matrícula profesional ${engineer.registration}, de ${engineer.company}, NIT ${engineer.nit}, línea ${engineer.businessLine}, para realizar en ${corporate ? "su" : "mi"} nombre y representación las siguientes gestiones ante ${fields.gridOperator}:`, { after: 4 });
  for (const power of POWERS) layout.paragraph(power, { after: 2, keep: true });
  layout.paragraph("La presente autorización se expide para los fines pertinentes.", { after: 7, keep: true });
  layout.signature(fields, corporate);

  // La referencia sólo forma parte del nombre del archivo, nunca del texto de autorización.
  const safeCode = (typeof code === "string" ? code : "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "formato";
  return {
    base64: layout.finish(),
    fileName: `autorizacion-red-${safeCode}.pdf`,
    mimeType: "application/pdf",
  };
}
