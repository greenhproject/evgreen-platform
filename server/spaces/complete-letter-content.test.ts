import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SPACE_LETTER_VERSION, SPACE_LETTER_TITLE, SPACE_LETTER_ISSUER,
  SPACE_LETTER_INTRO, SPACE_LETTER_DECLARATION, SPACE_LETTER_ALLY_TERMS,
  SPACE_LETTER_EVGREEN_TERMS, SPACE_LETTER_LEGAL_NOTE, SPACE_LETTER_ACCEPTANCE,
  SPACE_LETTER_RECONSTRUCTION_NOTICE, SPACE_LETTER_TEXT,
} from "../../shared/space-letter-content";

const mocks = vi.hoisted(() => ({
  route: vi.fn(), acceptHook: vi.fn(), allyHook: vi.fn(), accept: vi.fn(), ally: vi.fn(),
  toastSuccess: vi.fn(), toastError: vi.fn(), fetch: vi.fn(),
  documents: [] as Array<{
    text: ReturnType<typeof vi.fn>;
    splitTextToSize: ReturnType<typeof vi.fn>;
    setProperties: ReturnType<typeof vi.fn>;
    setCreationDate: ReturnType<typeof vi.fn>;
    output: ReturnType<typeof vi.fn>;
  }>,
}));
vi.mock("wouter", () => ({ useRoute: mocks.route }));
vi.mock("@/lib/trpc", () => ({ trpc: { spaces: {
  acceptLetter: { useMutation: mocks.acceptHook },
  downloadAllySpacePdf: { useMutation: mocks.allyHook },
} } }));
vi.mock("sonner", () => ({ toast: { success: mocks.toastSuccess, error: mocks.toastError } }));

// Exercise the real PDF compositor, capturing every text call, without creating or saving a real PDF.
vi.mock("jspdf", () => ({
  jsPDF: vi.fn(function () {
    const doc = {
      internal: { pageSize: { getWidth: () => 215.9, getHeight: () => 279.4 } },
      setProperties: vi.fn(), setCreationDate: vi.fn(), addImage: vi.fn(),
      setFont: vi.fn(), setFontSize: vi.fn(), setTextColor: vi.fn(),
      setDrawColor: vi.fn(), setLineWidth: vi.fn(), line: vi.fn(),
      text: vi.fn(), splitTextToSize: vi.fn((text: string) => [text]),
      addPage: vi.fn(), getNumberOfPages: vi.fn(() => 2), setPage: vi.fn(),
      output: vi.fn(() => Uint8Array.from([37, 80, 68, 70, 45]).buffer),
    };
    mocks.documents.push(doc);
    return doc;
  }),
}));

import SpaceLetterAccept from "../../client/src/pages/SpaceLetterAccept";
import { generateSignedLetterPdf, generateCompleteRecordedLetterPdf, type LetterPdfData } from "./letter-pdf-service";

const TOKEN = "synthetic-public-letter-token";
const OLD_NIT = "901.856.696-1";
const CANONICAL_PARAGRAPHS = [
  SPACE_LETTER_INTRO, SPACE_LETTER_DECLARATION, ...SPACE_LETTER_ALLY_TERMS,
  ...SPACE_LETTER_EVGREEN_TERMS, SPACE_LETTER_LEGAL_NOTE, SPACE_LETTER_ACCEPTANCE,
];
const FORBIDDEN_NEW_POWERS = /poder de representaci[oó]n|poder especial|poder amplio|mandato irrevocable|representaci[oó]n ante (?:el operador|operadores)|actuar en (?:mi|su) nombre|suscribir contratos en (?:mi|su) nombre|radicar (?:solicitudes|tr[aá]mites) en (?:mi|su) nombre/i;
const DATA: LetterPdfData = {
  spaceName: "Espacio sintético", spaceType: "parking", city: "Bogotá", department: "Cundinamarca",
  address: "Dirección sintética", code: "SPE-QA-0018", signerName: "Firmante sintético",
  signerDocument: "123456789", signerIp: "192.0.2.18", signerUserAgent: "Synthetic QA browser",
  signedAt: new Date("2026-08-18T11:00:00Z"), submitterName: "Postulante sintético",
  submitterEmail: "owner@example.invalid", submitterPhone: "0000000",
};

function renderPage() {
  return renderToStaticMarkup(createElement(SpaceLetterAccept));
}

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
}

function pdfText(index = 0) {
  return mocks.documents[index].text.mock.calls.map(([text]) => text as string);
}

function paragraphMarkup(html: string) {
  return [...html.matchAll(/<(p|li|span)\b[^>]*>([\s\S]*?)<\/\1>/g)]
    .map(match => match[2].replace(/<[^>]*>/g, ""));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.documents.length = 0;
  vi.stubGlobal("React", React);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockRejectedValue(new Error("Network is forbidden in this suite"));
  mocks.route.mockReturnValue([true, { token: TOKEN }]);
  mocks.acceptHook.mockReturnValue({ mutateAsync: mocks.accept, isPending: false });
  mocks.allyHook.mockReturnValue({ mutateAsync: mocks.ally, isPending: false });
});

afterEach(() => {
  for (const mock of [mocks.accept, mocks.ally, mocks.toastSuccess, mocks.toastError, mocks.fetch]) {
    expect(mock).not.toHaveBeenCalled();
  }
  vi.unstubAllGlobals();
});

describe("canonical version and wording consumed by the actual acceptance screen", () => {
  it("pins the approved version, issuer and aggregate text without inventing additional clauses", () => {
    expect(SPACE_LETTER_VERSION).toBe("2026-12-10.2");
    expect(SPACE_LETTER_TITLE).toBe("Carta de intención y autorización de estudios técnicos");
    expect(SPACE_LETTER_ISSUER).toEqual({ name: "Green House Project", nit: "901.447.678-0", businessLine: "EVGreen" });
    expect(SPACE_LETTER_ALLY_TERMS).toHaveLength(4);
    expect(SPACE_LETTER_EVGREEN_TERMS).toHaveLength(3);
    expect(SPACE_LETTER_TEXT).toBe([
      SPACE_LETTER_TITLE, SPACE_LETTER_INTRO, SPACE_LETTER_DECLARATION,
      ...SPACE_LETTER_ALLY_TERMS, "EVGreen se compromete a:", ...SPACE_LETTER_EVGREEN_TERMS,
      SPACE_LETTER_LEGAL_NOTE, SPACE_LETTER_ACCEPTANCE,
    ].join("\n\n"));
    expect(SPACE_LETTER_TEXT).not.toMatch(FORBIDDEN_NEW_POWERS);
    expect(SPACE_LETTER_TEXT).not.toContain(OLD_NIT);
  });

  it("renders the real page and its title, current version and NIT rather than a test replica", () => {
    const html = renderPage();
    expect(mocks.route).toHaveBeenCalledWith("/carta-intencion/:token");
    expect(mocks.acceptHook).toHaveBeenCalledTimes(1);
    expect(mocks.allyHook).toHaveBeenCalledTimes(1);
    expect(html).toMatch(new RegExp(`<h1[^>]*>${escapeHtml(SPACE_LETTER_TITLE)}</h1>`));
    expect(html).toContain(`Versión del documento: ${SPACE_LETTER_VERSION}`);
    expect(html).toContain(`${SPACE_LETTER_ISSUER.name} (NIT ${SPACE_LETTER_ISSUER.nit})`);
    expect(html).not.toContain(OLD_NIT);
    expect(html).not.toContain(SPACE_LETTER_RECONSTRUCTION_NOTICE);
    expect(html).not.toMatch(FORBIDDEN_NEW_POWERS);
    expect(mocks.documents).toHaveLength(0);
  });

  it.each(CANONICAL_PARAGRAPHS)("renders the entire canonical paragraph verbatim: %s", paragraph => {
    const html = renderPage();
    expect(html).toContain(escapeHtml(paragraph));
    expect(html.split(escapeHtml(paragraph))).toHaveLength(2);
  });

  it("keeps all clauses ordered and separate, including the legal note and actual acceptance checkbox", () => {
    const html = renderPage();
    const paragraphs = paragraphMarkup(html);
    const canonicalFromPage = paragraphs
      .map(text => text.replace(/^Nota legal: /, ""))
      .filter(text => CANONICAL_PARAGRAPHS.includes(text));
    expect(canonicalFromPage).toEqual(CANONICAL_PARAGRAPHS);
    const lists = [...html.matchAll(/<ul\b[^>]*>([\s\S]*?)<\/ul>/g)];
    expect(lists).toHaveLength(2);
    for (const [index, terms] of [SPACE_LETTER_ALLY_TERMS, SPACE_LETTER_EVGREEN_TERMS].entries()) {
      const listItems = [...lists[index][1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(match => match[1]);
      expect(listItems).toEqual(terms.map(escapeHtml));
    }
    expect(html).toMatch(/<strong>Nota legal:<\/strong> /);
    const acceptanceLabel = [...html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)]
      .find(match => match[1].includes('type="checkbox"'))?.[1];
    expect(acceptanceLabel).toBeDefined();
    expect(acceptanceLabel).toContain(escapeHtml(SPACE_LETTER_ACCEPTANCE));
    expect(html).toMatch(/<button\b[^>]*disabled=""[^>]*>[\s\S]*?Firmar Carta de Intención/);
  });

  it("preserves mobile padding, bounded fluid width, responsive card padding and full-width signature controls", () => {
    const html = renderPage();
    const classes = [...html.matchAll(/class="([^"]*)"/g)].map(match => match[1].split(/\s+/));
    expect(classes.some(tokens => ["max-w-2xl", "mx-auto", "px-4"].every(token => tokens.includes(token)))).toBe(true);
    expect(classes.filter(tokens => tokens.includes("p-6") && tokens.includes("sm:p-8"))).toHaveLength(2);
    expect(classes.some(tokens => ["prose", "prose-invert", "max-w-none"].every(token => tokens.includes(token)))).toBe(true);
    const button = html.match(/<button\b[^>]*class="([^"]*)"[^>]*>/)?.[1].split(/\s+/);
    expect(button).toContain("w-full");
    expect([...html.matchAll(/<input\b[^>]*data-slot="input"[^>]*class="([^"]*)"/g)]).toHaveLength(2);
    expect(html).not.toMatch(/(?:min-width|width):\s*(?:[7-9]\d\d|\d{4,})px/);
  });
});

describe("screen/PDF content consistency using the real PDF compositor with an in-memory drawing adapter", () => {
  it("feeds every approved clause to the PDF text API verbatim and in the same order as the screen", () => {
    const html = renderPage();
    const bytes = generateSignedLetterPdf(DATA);
    expect(Buffer.isBuffer(bytes)).toBe(true);
    expect(mocks.documents).toHaveLength(1);
    const text = pdfText();
    const approved = [SPACE_LETTER_TITLE, ...CANONICAL_PARAGRAPHS];
    expect(text.filter(value => approved.includes(value))).toEqual(approved);
    for (const clause of approved) {
      expect(html).toContain(escapeHtml(clause));
      expect(text.filter(value => value === clause)).toHaveLength(1);
    }
    expect(text).toContain("EVGreen se compromete a:");
    const splitParagraphs = mocks.documents[0].splitTextToSize.mock.calls.map(([paragraph]) => paragraph as string);
    const terms = splitParagraphs.slice(0, splitParagraphs.indexOf("Anexo · Datos de la aceptación"));
    // Exact body equality catches omitted clauses and any new legal powers, not merely a keyword subset.
    expect(terms).toEqual([
      SPACE_LETTER_TITLE, `Versión del texto: ${SPACE_LETTER_VERSION}`,
      SPACE_LETTER_INTRO, SPACE_LETTER_DECLARATION, ...SPACE_LETTER_ALLY_TERMS,
      ...SPACE_LETTER_EVGREEN_TERMS, "Nota legal", SPACE_LETTER_LEGAL_NOTE, SPACE_LETTER_ACCEPTANCE,
    ]);
    expect(text.join("\n")).not.toMatch(FORBIDDEN_NEW_POWERS);
    expect(text.join("\n")).not.toContain(OLD_NIT);
    expect(text).not.toContain(SPACE_LETTER_RECONSTRUCTION_NOTICE);
    expect(mocks.documents[0].setProperties).toHaveBeenCalledWith(expect.objectContaining({
      title: SPACE_LETTER_TITLE, subject: `Carta completa y datos de aceptación | Versión ${SPACE_LETTER_VERSION}`,
      author: SPACE_LETTER_ISSUER.name, creator: `${SPACE_LETTER_ISSUER.businessLine} | ${SPACE_LETTER_ISSUER.name}`,
    }));
  });

  it("keeps original acceptance evidence and the correct issuer in the PDF, without redefining its date", () => {
    const original = structuredClone(DATA);
    generateSignedLetterPdf(DATA);
    const text = pdfText();
    expect(text).toContain(`${SPACE_LETTER_ISSUER.name} | NIT ${SPACE_LETTER_ISSUER.nit}`);
    expect(text).toContain(`${SPACE_LETTER_ISSUER.businessLine} | ${SPACE_LETTER_ISSUER.name} | NIT ${SPACE_LETTER_ISSUER.nit}`);
    expect(text).toContain(`Aceptación original · UTC: ${DATA.signedAt.toISOString()}`);
    expect(text).toContain(`Firmante registrado: ${DATA.signerName}`);
    expect(text).toContain(`Documento registrado: ${DATA.signerDocument}`);
    expect(mocks.documents[0].setCreationDate).toHaveBeenCalledWith(DATA.signedAt);
    expect(mocks.documents[0].setCreationDate.mock.calls[0][0]).toBe(DATA.signedAt);
    expect(DATA).toEqual(original);
  });

  it("keeps historical terms and acceptance intact without reconstruction notices or added authority", () => {
    const issuedAt = new Date("2026-12-10T17:00:00Z");
    const original = structuredClone(DATA);
    generateCompleteRecordedLetterPdf(DATA, issuedAt);
    const text = pdfText();
    expect(text).not.toContain(SPACE_LETTER_RECONSTRUCTION_NOTICE);
    expect(text).toContain(`Texto de referencia: ${SPACE_LETTER_VERSION}`);
    expect(text).not.toContain(`Versión del texto: ${SPACE_LETTER_VERSION}`);
    expect(text).toContain("Fórmula de aceptación:");
    expect(text).toContain("Anexo · Datos de la aceptación");
    expect(text).toContain("Carta de intención | Continuación");
    expect(text).toContain(`Firmante registrado: ${DATA.signerName}`);
    expect(text).toContain(`Documento registrado: ${DATA.signerDocument}`);
    expect(text).toContain(`IP registrada: ${DATA.signerIp}`);
    expect(text).toContain(`Navegador registrado (User-Agent): ${DATA.signerUserAgent}`);
    expect(text).toContain("Aceptación original · Bogotá: 18/08/2026, 06:00:00 (America/Bogota, UTC-05:00)");
    expect(text).toContain(`Aceptación original · UTC: ${DATA.signedAt.toISOString()}`);
    expect(text).not.toContain(`Aceptación original · UTC: ${issuedAt.toISOString()}`);
    expect(text).toContain("Generación del documento");
    expect(text).toContain("Fecha de generación del documento · Bogotá: 10/12/2026, 12:00:00 (America/Bogota, UTC-05:00)");
    expect(text).toContain(`Fecha de generación del documento · UTC: ${issuedAt.toISOString()}`);
    expect(text).toContain("Datos del espacio · Expediente actual");
    expect(text).not.toContain("Datos del espacio postulado");
    expect(text).toContain(`Nombre del espacio: ${DATA.spaceName}`);
    expect(text).toContain(`Dirección: ${DATA.address}`);
    expect(text.filter(value => CANONICAL_PARAGRAPHS.includes(value))).toEqual(CANONICAL_PARAGRAPHS);
    const splitParagraphs = mocks.documents[0].splitTextToSize.mock.calls.map(([paragraph]) => paragraph as string);
    expect(splitParagraphs.slice(0, splitParagraphs.indexOf("Anexo · Datos de la aceptación"))).toEqual([
      SPACE_LETTER_TITLE, `Texto de referencia: ${SPACE_LETTER_VERSION}`,
      SPACE_LETTER_INTRO, SPACE_LETTER_DECLARATION, ...SPACE_LETTER_ALLY_TERMS,
      ...SPACE_LETTER_EVGREEN_TERMS, "Nota legal", SPACE_LETTER_LEGAL_NOTE,
      "Fórmula de aceptación:", SPACE_LETTER_ACCEPTANCE,
    ]);
    for (const forbidden of [
      /copia reconstruida|carta reconstruida/i, /no constituye una nueva|no genera una nueva|nueva aceptación|nueva firma/i,
      /no reemplaza|no se dispone|huella original|SHA-256|snapshot/i,
      /Emisión de (?:esta|la) copia|Registro conservado y contexto/i,
    ]) expect(text.join("\n")).not.toMatch(forbidden);
    expect(text.join("\n")).not.toMatch(FORBIDDEN_NEW_POWERS);
    expect(text.join("\n")).not.toContain(OLD_NIT);
    expect(mocks.documents[0].setProperties).toHaveBeenCalledWith(expect.objectContaining({
      title: SPACE_LETTER_TITLE,
      subject: `Carta completa desde aceptación registrada | Referencia del texto ${SPACE_LETTER_VERSION}`,
      author: SPACE_LETTER_ISSUER.name, creator: `${SPACE_LETTER_ISSUER.businessLine} | ${SPACE_LETTER_ISSUER.name}`,
    }));
    expect(mocks.documents[0].setCreationDate).toHaveBeenCalledWith(issuedAt);
    expect(DATA).toEqual(original);
  });
});
