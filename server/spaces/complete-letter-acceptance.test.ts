import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPACE_LETTER_VERSION } from "../../shared/space-letter-content";
import { spaceSubmissions } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(), settings: vi.fn(), signedPdf: vi.fn(), evidencePdf: vi.fn(),
  storagePut: vi.fn(), storageGet: vi.fn(), commit: vi.fn(), invitation: vi.fn(),
  ensureRequestAndOutbox: vi.fn(), resend: vi.fn(), sendEmail: vi.fn(),
  emailParams: vi.fn(), notify: vi.fn(), score: vi.fn(), allyPdf: vi.fn(),
  prospectoPdf: vi.fn(), fetch: vi.fn(), events: [] as string[],
}));
vi.mock("../db", () => ({ getDb: mocks.getDb, getPlatformSettings: mocks.settings }));
vi.mock("../storage", () => ({ storagePut: mocks.storagePut, storageGet: mocks.storageGet }));
vi.mock("./letter-pdf-service", () => ({ generateSignedLetterPdf: mocks.signedPdf, generateLetterAcceptanceEvidencePdf: mocks.evidencePdf }));
vi.mock("./letter-feasibility-acceptance", () => ({ commitLetterAcceptance: mocks.commit }));
vi.mock("./feasibility/service", () => ({
  sendFeasibilityInvitation: mocks.invitation,
  ensureFeasibilityRequest: mocks.ensureRequestAndOutbox,
}));
vi.mock("../email/resend-client", () => ({ getResendClient: mocks.resend }));
vi.mock("../utils/email-helper", () => ({ buildEmailParams: mocks.emailParams }));
vi.mock("../_core/notification", () => ({ notifyOwner: mocks.notify }));
vi.mock("./space-ai-scoring", () => ({ scoreSpaceInvestment: mocks.score }));
vi.mock("./ally-space-pdf-service", () => ({ generateAllySpacePdf: mocks.allyPdf }));
vi.mock("./prospecto-pdf-service", () => ({ generateProspectoPdf: mocks.prospectoPdf }));

import { spacesRouter } from "./spaces-router";

type AcceptInput = Parameters<ReturnType<typeof spacesRouter.createCaller>["acceptLetter"]>[0];
const NOW = new Date("2026-12-10T17:20:35.123Z");
const MAX_BYTES = 20 * 1024 * 1024;
// Deliberately synthetic magic bytes, not a real PDF or a filesystem fixture.
const PDF_BYTES = Buffer.from("%PDF-1.7\nQA in-memory compositor result\n%%EOF\n");
const RECEIPT = { key: "synthetic-storage/complete-letter.pdf", url: "https://storage.example.invalid/complete-letter.pdf" };
const FEASIBILITY = { requestId: 77, token: "synthetic-feasibility", url: "/factibilidad/synthetic-feasibility" };
const CONSERVATION_ERROR = "No se pudo conservar la carta completa. La aceptación no se registró; inténtalo de nuevo.";
const VERSION_ERROR = "La carta se actualizó. Recarga la página y revisa el texto completo antes de firmar.";
const INTERNAL_SECRET = "provider-private-key=DO_NOT_EXPOSE https://private.example.invalid/?signature=DO_NOT_EXPOSE";
const VALID_INPUT = { token: "synthetic-letter-token", signerName: "Firmante sintético", signerDocument: "123456789", documentVersion: SPACE_LETTER_VERSION };

function context(headers: Record<string, string> = {
  "x-forwarded-for": " 192.0.2.18 , 198.51.100.2",
  "user-agent": "Synthetic QA browser",
}): TrpcContext {
  return { user: null, req: { headers, protocol: "https", socket: { remoteAddress: "198.51.100.10" } }, res: {} } as TrpcContext;
}

function memoryDb(overrides: Record<string, unknown> = {}, missing = false) {
  const submission = {
    id: 18, code: "SPE-QA-0018", spaceName: "Espacio sintético", spaceType: "parking",
    city: "Bogotá", department: "Cundinamarca", address: "Dirección sintética",
    submitterName: "Postulante sintético", submitterEmail: "owner@example.invalid", submitterPhone: "0000000",
    spaceStatus: "letter_sent", letterToken: VALID_INPUT.token, letterAcceptedAt: null,
    signedLetterPdfKey: null, signedLetterPdfUrl: null, ...overrides,
  };
  const original = structuredClone(submission);
  const limit = vi.fn(async () => missing ? [] : [submission]);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn((table: any) => {
    expect(getTableName(table)).toBe("space_submissions");
    return { where };
  });
  const db = {
    select: vi.fn(() => ({ from })), update: vi.fn(), insert: vi.fn(),
    delete: vi.fn(), execute: vi.fn(), transaction: vi.fn(),
  };
  mocks.getDb.mockResolvedValue(db);
  return { db, submission, original, from, where, limit };
}
let state: ReturnType<typeof memoryDb>;

function accept(input: unknown = VALID_INPUT, ctx = context()) {
  return spacesRouter.createCaller(ctx).acceptLetter(input as AcceptInput);
}

function expectNoPostCommitEffects() {
  for (const mock of [mocks.invitation, mocks.ensureRequestAndOutbox, mocks.resend,
    mocks.sendEmail, mocks.emailParams, mocks.notify]) expect(mock).not.toHaveBeenCalled();
}

function expectNoAcceptanceEffects() {
  expect(mocks.commit).not.toHaveBeenCalled();
  expectNoPostCommitEffects();
}

function expectNoDocumentPipeline() {
  expect(mocks.signedPdf).not.toHaveBeenCalled();
  expect(mocks.storagePut).not.toHaveBeenCalled();
  expectNoAcceptanceEffects();
}

async function expectConservationError() {
  const error = await accept().then(() => { throw new Error("Expected a conservation failure"); }, error => error);
  expect(error).toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: CONSERVATION_ERROR });
  expect(error.cause).toBeUndefined();
  for (const secret of [INTERNAL_SECRET, "DO_NOT_EXPOSE", "provider-private-key", RECEIPT.key, RECEIPT.url, "Invalid complete letter PDF", "Incomplete PDF storage receipt"]) {
    expect(error.message).not.toContain(secret);
  }
  expectNoAcceptanceEffects();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.events.length = 0;
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockRejectedValue(new Error("Network is forbidden in this suite"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.signedPdf.mockImplementation(() => { mocks.events.push("PDF"); return PDF_BYTES; });
  mocks.storagePut.mockImplementation(async () => { mocks.events.push("storage"); return RECEIPT; });
  mocks.commit.mockImplementation(async () => { mocks.events.push("commit"); return FEASIBILITY; });
  mocks.invitation.mockImplementation(async () => { mocks.events.push("invitation"); return { success: true }; });
  mocks.resend.mockResolvedValue({ emails: { send: mocks.sendEmail } });
  mocks.emailParams.mockImplementation(params => ({ ...params, text: "Synthetic email rendering" }));
  mocks.sendEmail.mockImplementation(async () => { mocks.events.push("email"); return { data: { id: "synthetic-message" } }; });
  state = memoryDb();
});

afterEach(() => {
  // Only the mocked commit may own persistence/outbox. The real route must not write around it.
  expect(state.submission).toEqual(state.original);
  for (const mock of [state.db.update, state.db.insert, state.db.delete, state.db.execute,
    state.db.transaction, mocks.ensureRequestAndOutbox, mocks.settings, mocks.storageGet,
    mocks.evidencePdf, mocks.allyPdf, mocks.prospectoPdf, mocks.score, mocks.fetch]) {
    expect(mock).not.toHaveBeenCalled();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("spaces.acceptLetter — real public caller, no database or network", () => {
  it("is the real public mutation and accepts without an authenticated user", async () => {
    expect(spacesRouter._def.procedures.acceptLetter._def.type).toBe("mutation");
    await expect(accept()).resolves.toMatchObject({ success: true });
  });

  it.each([undefined, "", "2026-12-10.2", "2026-12-10.1", "2026-12-09", `${SPACE_LETTER_VERSION} `])(
    "rejects absent/stale documentVersion %j before even acquiring a database", async documentVersion => {
      mocks.getDb.mockResolvedValue(null);
      const input = { ...VALID_INPUT, documentVersion };
      if (documentVersion === undefined) delete input.documentVersion;
      const error = await accept(input).catch(error => error);
      expect(error).toMatchObject({ code: "PRECONDITION_FAILED", message: VERSION_ERROR });
      expect(error.cause).toBeUndefined();
      expect(mocks.getDb).not.toHaveBeenCalled();
      expectNoDocumentPipeline();
    },
  );

  it.each([
    { signerName: "" }, { signerName: "   " }, { signerName: " A " },
    { signerName: "a".repeat(256) }, { signerName: null },
    { signerDocument: "" }, { signerDocument: " 1234 " },
    { signerDocument: "1".repeat(51) }, { signerDocument: 12345 },
    { documentVersion: "v".repeat(41) }, { documentVersion: null }, { token: null },
  ])("rejects invalid signer/version input %j without any database access", async patch => {
    await expect(accept({ ...VALID_INPUT, ...patch })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expectNoDocumentPipeline();
  });

  it.each([[" AB ", " 12345 "], [` ${"A".repeat(255)} `, ` ${"1".repeat(50)} `]])(
    "trims signer values before enforcing inclusive min/max boundaries", async (signerName, signerDocument) => {
      await expect(accept({ ...VALID_INPUT, signerName, signerDocument })).resolves.toMatchObject({ success: true });
      const expected = { signerName: signerName.trim(), signerDocument: signerDocument.trim() };
      expect(mocks.signedPdf).toHaveBeenCalledWith(expect.objectContaining(expected));
      expect(mocks.commit).toHaveBeenCalledWith(state.db, state.submission, expect.objectContaining(expected));
    },
  );

  it("returns an actionable database error without starting document generation", async () => {
    mocks.getDb.mockResolvedValue(null);
    await expect(accept()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "Base de datos no disponible" });
    expectNoDocumentPipeline();
  });

  it("queries only the real token column and reports an invalid token without effects", async () => {
    state = memoryDb({}, true);
    await expect(accept()).rejects.toMatchObject({ code: "NOT_FOUND", message: "Token de carta de intención inválido o expirado" });
    expect(state.db.select).toHaveBeenCalledTimes(1);
    expect(state.from).toHaveBeenCalledWith(spaceSubmissions);
    expect(state.limit).toHaveBeenCalledWith(1);
    const chunks = state.where.mock.calls[0][0].queryChunks;
    expect(chunks).toContain(spaceSubmissions.letterToken);
    expect(chunks.some((chunk: any) => chunk?.value === VALID_INPUT.token)).toBe(true);
    expectNoDocumentPipeline();
  });

  it("rejects an existing signature without regenerating it or replacing its original time", async () => {
    state = memoryDb({ letterAcceptedAt: "2026-08-18 11:00:00", spaceStatus: "letter_accepted", letterSignerName: "Original signer" });
    await expect(accept()).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Esta carta de intención ya fue aceptada" });
    expect(state.submission.letterAcceptedAt).toBe("2026-08-18 11:00:00");
    expectNoDocumentPipeline();
  });

  it.each(["submitted", "under_review", "approved", "letter_accepted", "published", "operational", null])(
    "rejects pipeline state %j before PDF/upload/commit", async spaceStatus => {
      state = memoryDb({ spaceStatus });
      await expect(accept()).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Esta postulación no está en estado de firma de carta" });
      expectNoDocumentPipeline();
    },
  );
});

describe("complete letter conservation is a prerequisite for every acceptance effect", () => {
  it("conceals PDF generation exceptions and never uploads or commits", async () => {
    mocks.signedPdf.mockImplementation(() => { throw new Error(INTERNAL_SECRET); });
    await expectConservationError();
    expect(mocks.storagePut).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", Buffer.alloc(0)], ["truncated magic", Buffer.from("%PDF")],
    ["HTML", Buffer.from("<html>Private provider response</html>")],
    ["wrong magic", Buffer.from("not a PDF")], ["leading whitespace", Buffer.from(" \n%PDF-1.7")],
    ["missing result", undefined], ["null result", null], ["string instead of bytes", "%PDF-1.7"],
  ])("rejects %s PDF output with the safe error and zero writes/outbox/email", async (_label, bytes) => {
    mocks.signedPdf.mockReturnValue(bytes);
    await expectConservationError();
    expect(mocks.storagePut).not.toHaveBeenCalled();
  });

  it("rejects PDF output one byte over 20 MiB before storage", async () => {
    const bytes = Buffer.alloc(MAX_BYTES + 1, 0x61);
    PDF_BYTES.copy(bytes);
    mocks.signedPdf.mockReturnValue(bytes);
    await expectConservationError();
    expect(mocks.storagePut).not.toHaveBeenCalled();
  });

  it("preserves exact bytes at the inclusive 20 MiB limit", async () => {
    const bytes = Buffer.alloc(MAX_BYTES, 0x61);
    PDF_BYTES.copy(bytes);
    mocks.signedPdf.mockReturnValue(bytes);
    await expect(accept()).resolves.toMatchObject({ success: true });
    expect(mocks.storagePut.mock.calls[0][1]).toBe(bytes);
    expect(mocks.storagePut.mock.calls[0][1].length).toBe(MAX_BYTES);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it("conceals storage provider failures and never commits acceptance", async () => {
    mocks.storagePut.mockRejectedValue(new Error(INTERNAL_SECRET));
    await expectConservationError();
    expect(mocks.signedPdf).toHaveBeenCalledTimes(1);
    expect(mocks.storagePut).toHaveBeenCalledTimes(1);
  });

  it.each([
    undefined, null, {}, { key: RECEIPT.key }, { url: RECEIPT.url },
    { ...RECEIPT, key: "" }, { ...RECEIPT, key: " \n " },
    { ...RECEIPT, url: "" }, { ...RECEIPT, url: " \t " },
    { ...RECEIPT, key: null }, { ...RECEIPT, url: null },
    { ...RECEIPT, key: 123 }, { ...RECEIPT, url: 123 },
  ])("requires a complete nonempty storage receipt, not %j", async receipt => {
    mocks.storagePut.mockResolvedValue(receipt);
    await expectConservationError();
    expect(mocks.storagePut).toHaveBeenCalledTimes(1);
  });
});

describe("successful conservation precedes commit, invitation and signer copy", () => {
  it("passes explicit signer/site data, uploads once and commits the returned storage key, not the requested one", async () => {
    const result = await accept({ ...VALID_INPUT, signerName: "  Firmante sintético  ", signerDocument: " 123456789 " });
    expect(mocks.signedPdf).toHaveBeenCalledTimes(1);
    expect(mocks.signedPdf).toHaveBeenCalledWith({
      spaceName: state.submission.spaceName, spaceType: "parking", city: "Bogotá", department: "Cundinamarca",
      address: state.submission.address, code: "SPE-QA-0018", signerName: "Firmante sintético", signerDocument: "123456789",
      signerIp: "192.0.2.18", signerUserAgent: "Synthetic QA browser", signedAt: NOW,
      submitterName: state.submission.submitterName, submitterEmail: "owner@example.invalid", submitterPhone: "0000000",
    });
    expect(mocks.storagePut).toHaveBeenCalledTimes(1);
    expect(mocks.storagePut).toHaveBeenCalledWith(expect.stringMatching(/^spaces\/cartas-firmadas\/SPE-QA-0018-[a-f0-9]{16}\.pdf$/), PDF_BYTES, "application/pdf");
    expect(mocks.storagePut.mock.calls[0][1]).toBe(PDF_BYTES);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledWith(state.db, state.submission, {
      signedAt: NOW, signerName: "Firmante sintético", signerDocument: "123456789", clientIp: "192.0.2.18",
      userAgent: "Synthetic QA browser", pdfUrl: RECEIPT.url, pdfKey: RECEIPT.key,
    });
    expect(mocks.events).toEqual(["PDF", "storage", "commit", "invitation", "email"]);
    expect(mocks.invitation).toHaveBeenCalledTimes(1);
    expect(mocks.invitation).toHaveBeenCalledWith(18);
    expect(mocks.emailParams).toHaveBeenCalledWith(expect.objectContaining({
      to: "owner@example.invalid", html: expect.stringContaining(RECEIPT.url),
    }));
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    expect(mocks.sendEmail).toHaveBeenCalledWith(mocks.emailParams.mock.results[0].value);
    expect(result).toEqual({ success: true, spaceName: state.submission.spaceName, code: "SPE-QA-0018", pdfUrl: RECEIPT.url, feasibilityUrl: FEASIBILITY.url });
  });

  it("waits for storage, then for commit, then for invitation before sending the copy", async () => {
    const storageStarted = deferred<void>();
    const upload = deferred<typeof RECEIPT>();
    const commitStarted = deferred<void>();
    const commit = deferred<typeof FEASIBILITY>();
    const invitationStarted = deferred<void>();
    const invitation = deferred<{ success: boolean }>();
    mocks.storagePut.mockImplementation(() => { storageStarted.resolve(); return upload.promise; });
    mocks.commit.mockImplementation(() => { commitStarted.resolve(); return commit.promise; });
    mocks.invitation.mockImplementation(() => { invitationStarted.resolve(); return invitation.promise; });
    const result = accept();
    await storageStarted.promise;
    expectNoAcceptanceEffects();
    upload.resolve(RECEIPT);
    await commitStarted.promise;
    expectNoPostCommitEffects();
    commit.resolve(FEASIBILITY);
    await invitationStarted.promise;
    expect(mocks.resend).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    invitation.resolve({ success: true });
    await expect(result).resolves.toMatchObject({ success: true });
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("preserves the original signedAt object even when upload finishes much later", async () => {
    mocks.storagePut.mockImplementation(async () => {
      vi.setSystemTime(new Date("2026-12-10T18:45:00Z"));
      return RECEIPT;
    });
    await accept();
    const pdfDate = mocks.signedPdf.mock.calls[0][0].signedAt;
    const committedDate = mocks.commit.mock.calls[0][2].signedAt;
    expect(pdfDate).toBe(committedDate);
    expect(pdfDate.toISOString()).toBe(NOW.toISOString());
    expect(committedDate.getTime()).not.toBe(Date.now());
  });

  it("uses only established fallbacks for absent optional site data and request headers", async () => {
    state = memoryDb({ spaceType: null, department: null, submitterPhone: null });
    await accept(VALID_INPUT, context({}));
    expect(mocks.signedPdf).toHaveBeenCalledWith(expect.objectContaining({
      spaceType: "No especificado", department: "Colombia", submitterPhone: "", signerIp: "198.51.100.10", signerUserAgent: "unknown",
    }));
  });

  it("propagates a lost CAS without invitations, signer email, notification or a second commit", async () => {
    const message = "Esta carta ya fue aceptada o cambió de estado. Actualiza la página.";
    mocks.commit.mockRejectedValue(new TRPCError({ code: "BAD_REQUEST", message }));
    await expect(accept()).rejects.toMatchObject({ code: "BAD_REQUEST", message });
    expect(mocks.signedPdf).toHaveBeenCalledTimes(1);
    expect(mocks.storagePut).toHaveBeenCalledTimes(1);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expectNoPostCommitEffects();
  });

  it("does not roll back or recommit a conserved acceptance if invitation dispatch fails", async () => {
    mocks.invitation.mockRejectedValue(new Error(INTERNAL_SECRET));
    const result = await accept();
    expect(result).toMatchObject({ success: true, pdfUrl: RECEIPT.url });
    expect(JSON.stringify(result)).not.toContain(INTERNAL_SECRET);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledWith("[Spaces] Invitación documental pendiente de reintento.");
  });

  it("does not report a failed acceptance or repeat writes when signer-copy delivery fails", async () => {
    mocks.sendEmail.mockRejectedValue(new Error(INTERNAL_SECRET));
    const result = await accept();
    expect(result).toMatchObject({ success: true, pdfUrl: RECEIPT.url });
    expect(JSON.stringify(result)).not.toContain("DO_NOT_EXPOSE");
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    expect(mocks.invitation).toHaveBeenCalledTimes(1);
    expect(mocks.storagePut).toHaveBeenCalledTimes(1);
  });

  it.each([null, ""])("does not fabricate a copy recipient when email is %j", async submitterEmail => {
    state = memoryDb({ submitterEmail });
    await expect(accept()).resolves.toMatchObject({ success: true });
    expect(mocks.invitation).toHaveBeenCalledTimes(1);
    expect(mocks.resend).not.toHaveBeenCalled();
    expect(mocks.emailParams).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });
});
