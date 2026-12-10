/**
 * Cartas de intención y constancias de aceptación, generadas localmente.
 * El texto aprobado procede exclusivamente del módulo canónico compartido.
 * No hay persistencia, red, lectura de archivos ni nuevas aceptaciones aquí.
 */
import { createHash } from "node:crypto";
import { jsPDF } from "jspdf";
import { EVGREEN_LOGO_BASE64 } from "../../client/src/assets/evgreen-logo-base64";
import {
  SPACE_LETTER_VERSION,
  SPACE_LETTER_TITLE,
  SPACE_LETTER_INTRO,
  SPACE_LETTER_DECLARATION,
  SPACE_LETTER_ALLY_TERMS,
  SPACE_LETTER_EVGREEN_TERMS,
  SPACE_LETTER_LEGAL_NOTE,
  SPACE_LETTER_ACCEPTANCE,
  SPACE_LETTER_ISSUER,
  SPACE_LETTER_RECONSTRUCTION_NOTICE,
} from "../../shared/space-letter-content";
import { GHP_LETTER_LOGO } from "./letter-pdf-branding";

export interface LetterPdfData {
  spaceName: string;
  spaceType: string;
  city: string;
  department: string;
  address: string;
  code: string;
  signerName: string;
  signerDocument: string;
  signerIp: string;
  signerUserAgent: string;
  signedAt: Date;
  submitterName: string;
  submitterEmail: string;
  submitterPhone: string;
}

type AcceptanceData = Pick<LetterPdfData,
  "code" | "signerName" | "signerDocument" | "signerIp" | "signerUserAgent" | "signedAt"
>;

const GREEN = [34, 197, 94] as const;
const CYAN = [6, 182, 212] as const;
const INK = [30, 41, 59] as const;
const MUTED = [71, 85, 105] as const;

function validDate(value: Date, label: string): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error(`La fecha de ${label} no es válida.`);
  }
}

function bogota(value: Date): string {
  return new Intl.DateTimeFormat("es-CO", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23", timeZone: "America/Bogota",
  }).format(value);
}

function recorded(value: string): string {
  return value?.trim() ? value : "No registrado";
}

/**
 * Compositor de texto con reserva de encabezado/pie en TODAS las páginas.
 * Las líneas, incluso las de campos muy largos, se paginan sin elipsis.
 * Únicamente encabezados/pies y la versión usan menos de 10 pt.
 */
class LetterLayout {
  readonly doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
  readonly margin = 18;
  readonly width = this.doc.internal.pageSize.getWidth();
  readonly height = this.doc.internal.pageSize.getHeight();
  readonly contentWidth = this.width - this.margin * 2;
  readonly bottom = this.height - 25;
  y = 0;

  constructor(readonly mode: "signed" | "reconstructed" | "evidence", issuedAt: Date) {
    this.doc.setProperties({
      title: mode === "evidence" ? "Copia de constancia de aceptación" : SPACE_LETTER_TITLE,
      subject: mode === "signed"
        ? `Carta completa y datos de aceptación | Versión ${SPACE_LETTER_VERSION}`
        : mode === "reconstructed"
          ? `Copia reconstruida | Texto de referencia ${SPACE_LETTER_VERSION}`
          : "Registro de aceptación conservado; no reemplaza el PDF original",
      author: SPACE_LETTER_ISSUER.name,
      creator: `${SPACE_LETTER_ISSUER.businessLine} | ${SPACE_LETTER_ISSUER.name}`,
      keywords: mode === "reconstructed" ? "copia reconstruida, aceptación registrada" : "carta de intención, estudios técnicos",
    });
    this.doc.setCreationDate(issuedAt);
    this.header(true);
  }

  private header(first: boolean): void {
    const { doc, margin, width } = this;
    // Logos oficiales embebidos. Se preservan sus proporciones originales.
    doc.addImage(EVGREEN_LOGO_BASE64, "PNG", margin, 10, 36, 36 * 167 / 300, "evgreen-logo", "FAST");
    doc.addImage(GHP_LETTER_LOGO, "PNG", width - margin - 59, 13, 59, 59 * 75 / 517, "ghp-logo", "FAST");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...MUTED);
    doc.text(`${SPACE_LETTER_ISSUER.name} | NIT ${SPACE_LETTER_ISSUER.nit}`, width - margin, 27, { align: "right" });
    doc.setFontSize(8.5);
    doc.text(`${SPACE_LETTER_ISSUER.businessLine}, línea de negocio`, width - margin, 32, { align: "right" });
    doc.setDrawColor(...GREEN);
    doc.setLineWidth(0.65);
    doc.line(margin, 36, width - margin, 36);
    doc.setDrawColor(...CYAN);
    doc.line(width - margin - 24, 36, width - margin, 36);
    this.y = 44;
    if (!first) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...MUTED);
      doc.text(this.mode === "reconstructed"
        ? "Copia reconstruida | Continuación"
        : this.mode === "evidence" ? "Constancia de aceptación | Continuación" : "Carta de intención | Continuación", margin, this.y);
      this.y += 8;
    }
  }

  page(): void {
    this.doc.addPage();
    this.header(false);
  }

  private ensure(height: number): void {
    if (this.y + height > this.bottom) this.page();
  }

  paragraph(text: string, options: { bold?: boolean; size?: number; after?: number; keep?: boolean; muted?: boolean } = {}): void {
    const { doc } = this;
    const size = options.size ?? 10.5;
    const leading = size * 0.352778 * 1.27;
    const applyFont = () => {
      doc.setFont("helvetica", options.bold ? "bold" : "normal");
      doc.setFontSize(size);
      const color = options.muted ? MUTED : INK;
      doc.setTextColor(color[0], color[1], color[2]);
    };
    applyFont();
    // Ligero margen adicional frente al redondeo de métricas de las fuentes PDF.
    const lines: string[] = doc.splitTextToSize(text, this.contentWidth - 2);
    if (options.keep && lines.length * leading < this.bottom - 52) {
      this.ensure(lines.length * leading);
    }
    for (const line of lines) {
      this.ensure(leading);
      // header() modifica la fuente cuando una línea cruza de página.
      applyFont();
      doc.text(line, this.margin, this.y);
      this.y += leading;
    }
    this.y += options.after ?? 2.5;
  }

  section(title: string): void {
    this.ensure(19);
    this.y += 2;
    this.doc.setDrawColor(...GREEN);
    this.doc.setLineWidth(0.8);
    this.doc.line(this.margin, this.y - 3.5, this.margin, this.y + 0.8);
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(11);
    this.doc.setTextColor(...INK);
    this.doc.text(title, this.margin + 3, this.y);
    this.y += 7;
  }

  field(label: string, value: string): void {
    this.paragraph(`${label}: ${recorded(value)}`, { size: 10, after: 1.3, keep: true });
  }

  dates(label: string, value: Date): void {
    this.field(`${label} · Bogotá`, `${bogota(value)} (America/Bogota, UTC-05:00)`);
    this.field(`${label} · UTC`, value.toISOString());
  }

  finish(): Buffer {
    const { doc, margin, width, height } = this;
    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setDrawColor(...GREEN);
      doc.setLineWidth(0.35);
      doc.line(margin, height - 18, width - margin, height - 18);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(`${SPACE_LETTER_ISSUER.businessLine} | ${SPACE_LETTER_ISSUER.name} | NIT ${SPACE_LETTER_ISSUER.nit}`, margin, height - 12);
      doc.text(`Página ${page} de ${pages}`, width - margin, height - 12, { align: "right" });
      doc.setFontSize(8);
      doc.text(this.mode === "reconstructed" ? "Copia reconstruida · No constituye una nueva aceptación"
        : this.mode === "evidence" ? "Copia del registro de aceptación conservado" : "Carta completa · Registro de aceptación", margin, height - 7);
    }
    return Buffer.from(doc.output("arraybuffer"));
  }
}

function completeTerms(layout: LetterLayout, reconstructed: boolean): void {
  layout.paragraph(SPACE_LETTER_TITLE, { bold: true, size: 15, after: 3 });
  layout.paragraph(`${reconstructed ? "Texto de referencia" : "Versión del texto"}: ${SPACE_LETTER_VERSION}`, { size: 10, muted: true, after: 5 });
  if (reconstructed) {
    layout.paragraph("Copia reconstruida", { bold: true, size: 12, after: 3 });
  }
  layout.paragraph(SPACE_LETTER_INTRO);
  layout.paragraph(SPACE_LETTER_DECLARATION);
  // Sin paráfrasis, numeración intrusiva ni adiciones de facultades jurídicas.
  for (const term of SPACE_LETTER_ALLY_TERMS) layout.paragraph(term, { keep: true });
  layout.section("EVGreen se compromete a:");
  for (const term of SPACE_LETTER_EVGREEN_TERMS) layout.paragraph(term, { keep: true });
  layout.paragraph("Nota legal", { bold: true, size: 10, after: 2 });
  layout.paragraph(SPACE_LETTER_LEGAL_NOTE, { size: 10.5, after: 4, keep: true });
  if (reconstructed) {
    layout.paragraph("Fórmula de aceptación del texto de referencia (no es una nueva aceptación):", { bold: true, size: 10, after: 2 });
  }
  layout.paragraph(SPACE_LETTER_ACCEPTANCE, { size: 10.5, keep: true });
}

function siteContext(layout: LetterLayout, data: LetterPdfData, reconstructed: boolean): void {
  layout.section(reconstructed ? "Datos actuales del expediente" : "Datos del espacio postulado");
  if (reconstructed) {
    layout.paragraph("El contexto del sitio y los datos del postulante se consultan del expediente actual; no constituyen un snapshot histórico del momento de aceptación.", { size: 10, after: 3 });
  }
  layout.field("Código de postulación", data.code);
  layout.field("Nombre del espacio", data.spaceName);
  layout.field("Tipo de espacio", data.spaceType);
  layout.field("Ciudad", data.city);
  layout.field("Departamento", data.department);
  layout.field("Dirección", data.address);
  layout.section("Datos del postulante");
  layout.field("Nombre", data.submitterName);
  layout.field("Correo electrónico", data.submitterEmail);
  layout.field("Teléfono", data.submitterPhone);
}

function acceptanceRecord(layout: LetterLayout, data: AcceptanceData): void {
  layout.section("Aceptación electrónica registrada");
  layout.field("Firmante registrado", data.signerName);
  layout.field("Documento registrado", data.signerDocument);
  layout.dates("Aceptación original", data.signedAt);
  layout.field("IP registrada", data.signerIp);
  layout.field("Navegador registrado (User-Agent)", data.signerUserAgent);
}

/** Carta completa para una nueva aceptación; el llamador conserva este Buffer. */
export function generateSignedLetterPdf(data: LetterPdfData): Buffer {
  validDate(data.signedAt, "aceptación conservada");
  const layout = new LetterLayout("signed", data.signedAt);
  completeTerms(layout, false);
  layout.page();
  layout.paragraph("Anexo · Datos de la aceptación", { bold: true, size: 15, after: 4 });
  siteContext(layout, data, false);
  acceptanceRecord(layout, data);
  layout.section("Huella de datos de aceptación");
  // Fórmula conservada por compatibilidad. No es el hash del PDF ni de sus cláusulas.
  const input = `${data.code}|${data.signerName}|${data.signerDocument}|${data.signedAt.toISOString()}|${data.signerIp}`;
  const hash = createHash("sha256").update(input).digest("hex");
  layout.paragraph("SHA-256 de código, nombre, documento, fecha UTC e IP, separados por |. Esta huella corresponde a esos datos de aceptación, no al archivo PDF ni a la totalidad de su contenido.", { size: 10, after: 3, keep: true });
  layout.field("SHA-256", hash);
  return layout.finish();
}

/**
 * Carta completa de referencia junto a los datos originales conservados.
 * No afirma que la versión actual fuera firmada históricamente ni inventa hash.
 */
export function generateCompleteRecordedLetterPdf(data: LetterPdfData, issuedAt = new Date()): Buffer {
  validDate(data.signedAt, "aceptación conservada");
  validDate(issuedAt, "emisión de la copia");
  const layout = new LetterLayout("reconstructed", issuedAt);
  completeTerms(layout, true);
  layout.page();
  layout.paragraph("Anexo · Registro conservado y contexto", { bold: true, size: 15, after: 3 });
  layout.paragraph("Copia reconstruida", { bold: true, size: 11, after: 3 });
  layout.paragraph(SPACE_LETTER_RECONSTRUCTION_NOTICE, { size: 10, after: 4 });
  acceptanceRecord(layout, data);
  layout.section("Emisión de la copia");
  layout.dates("Emisión de esta copia", issuedAt);
  layout.paragraph("La emisión de esta copia no constituye una nueva firma ni modifica la aceptación registrada. No se dispone de una huella original del PDF para esta reconstrucción.", { size: 10, after: 4, keep: true });
  siteContext(layout, data, true);
  return layout.finish();
}

/**
 * API anterior: sólo evidencia, sin reproducir términos ni contexto del sitio.
 * Se conserva para consumidores existentes; no es la descarga de carta completa.
 */
export function generateLetterAcceptanceEvidencePdf(data: AcceptanceData, issuedAt = new Date()): Buffer {
  validDate(data.signedAt, "aceptación conservada");
  validDate(issuedAt, "emisión de la copia");
  const layout = new LetterLayout("evidence", issuedAt);
  layout.paragraph("Copia de constancia de aceptación", { bold: true, size: 15, after: 4 });
  layout.paragraph("Emitida desde el registro de firma conservado; no reemplaza el PDF original.", { size: 10.5, after: 5 });
  layout.field("Código del espacio", data.code);
  acceptanceRecord(layout, data);
  layout.section("Emisión de la copia");
  layout.dates("Emisión de esta copia", issuedAt);
  layout.paragraph("Esta copia reproduce los datos de aceptación conservados, no el contenido de la carta original. Su emisión no constituye una nueva firma ni modifica la aceptación registrada.", { size: 10.5, keep: true });
  return layout.finish();
}
