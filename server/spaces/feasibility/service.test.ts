import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ db: null as any, send: vi.fn() }));
vi.mock("../../_core/env", () => ({
  ENV: { cookieSecret: "unit-test-secret-only-not-real" },
}));
vi.mock("../../db", () => ({ getDb: async () => mocks.db }));
vi.mock("../../email/resend-client", () => ({
  getResendClient: async () => ({ emails: { send: mocks.send } }),
}));
import { MemoryFeasibilityDb } from "./test-memory-db";
import { spaceSubmissions } from "../../../drizzle/schema";
import { spaceFeasibilityRequests as requests } from "../../../drizzle/space-feasibility-schema";
import {
  CLAIM_LEASE_MS,
  RETRY_WINDOW_MS,
  assertRequestActive,
  emailCanBeClaimed,
  ensureFeasibilityRequest,
  frozenInvitation,
  processPendingFeasibilityInvitations,
  requestToken,
  resendInvitationForSubmission,
  sendFeasibilityInvitation,
} from "./service";
import { buildInvitationPayload, canonicalApplicationBase } from "./email";

let db: MemoryFeasibilityDb;
const submission = {
  id: 9,
  submitterEmail: "test@example.invalid",
  spaceName: "Espacio <seguro>",
  code: "UNIT-9",
  city: "Bogotá",
  letterAcceptedAt: new Date(),
};
beforeEach(() => {
  db = new MemoryFeasibilityDb();
  mocks.db = db;
  mocks.send
    .mockReset()
    .mockResolvedValue({ data: { id: "unit-provider-id" }, error: null });
  db.table(spaceSubmissions).push({ ...submission });
});
afterEach(() => {
  vi.unstubAllEnvs();
});
async function create() {
  await ensureFeasibilityRequest(db, submission);
  return db.table(requests)[0];
}
describe("feasibility request and frozen invitation", () => {
  it("inserts once under concurrent signature ensure calls and keeps the token independent", async () => {
    const results = await Promise.all([
      ensureFeasibilityRequest(db, submission),
      ensureFeasibilityRequest(db, submission),
    ]);
    expect(db.table(requests)).toHaveLength(1);
    expect(results[0]).toEqual(results[1]);
    expect(results[0].token).toMatch(/^[a-f0-9]{64}$/);
    expect(db.table(requests)[0].tokenHash).not.toBe(results[0].token);
    expect(db.table(requests)[0].tokenEncrypted).not.toContain(
      results[0].token
    );
    expect(results[0].url).toBe(
      `https://app.evgreen.lat/factibilidad/${results[0].token}`
    );
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rejects unsigned requests and checks expiry/revocation exactly", async () => {
    await expect(
      ensureFeasibilityRequest(db, { ...submission, letterAcceptedAt: null })
    ).rejects.toThrow("firmada");
    const request = await create();
    expect(() => assertRequestActive(request)).not.toThrow();
    expect(() =>
      assertRequestActive({ ...request, expiresAt: new Date(0) })
    ).toThrow("vencido");
    expect(() =>
      assertRequestActive({ ...request, revokedAt: new Date() })
    ).toThrow();
  });
  it("escapes HTML, lists 3/4 documents, has stable headers and restricts canonical origins", () => {
    vi.stubEnv("PUBLIC_APP_URL", "https://evil.example");
    vi.stubEnv("VITE_API_URL", "http://localhost");
    vi.stubEnv("APP_URL", "");
    expect(canonicalApplicationBase()).toBe("https://app.evgreen.lat");
    const first = buildInvitationPayload(submission, "a".repeat(64), 1);
    const second = buildInvitationPayload(submission, "a".repeat(64), 1);
    expect(first).toEqual(second);
    expect(first.html).toContain("&lt;seguro&gt;");
    expect(first.html).not.toContain("<seguro>");
    expect(first.html).toContain("Persona natural: 3 documentos");
    expect(first.html).toContain("Persona jurídica: 4 documentos");
    expect(first.text).toContain("/factibilidad/");
    expect(first.from).toContain("@evgreen.lat");
    expect(first.replyTo).toBe("admin@greenhproject.com");
    expect(first).not.toHaveProperty("attachments");
  });
});
describe("feasibility durable bounded outbox", () => {
  it("claims atomically: two simultaneous senders make one provider call", async () => {
    await create();
    const results = await Promise.all([
      sendFeasibilityInvitation(9),
      sendFeasibilityInvitation(9),
    ]);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(results.filter(item => item.success)).toHaveLength(1);
    expect(db.table(requests)[0]).toMatchObject({
      emailStatus: "ENVIADO",
      emailAttempts: 1,
      emailProviderId: "unit-provider-id",
      sendingClaimAt: null,
    });
    expect(mocks.send.mock.calls[0][1].idempotencyKey).toBe(
      "feasibility-invite-1"
    );
    expect(db.writes[0].where).toContain("email_status");
    expect(db.writes[0].where).toContain("email_attempts");
  });
  it("checks provider errors rather than mistaking resolved SDK failures for acceptance, then retries identical payload", async () => {
    await create();
    mocks.send.mockResolvedValueOnce({
      data: null,
      error: {
        name: "rate_limit_exceeded",
        message: "payload contains private details",
      },
    });
    expect(await sendFeasibilityInvitation(9)).toEqual({ success: false });
    const row = db.table(requests)[0];
    expect(row.emailStatus).toBe("FALLIDO");
    expect(row.emailErrorCode).toBe("rate_limit_exceeded");
    expect(JSON.stringify(row)).not.toContain("private details");
    row.nextAttemptAt = new Date(0);
    vi.stubEnv("PUBLIC_APP_URL", "https://evgreen.lat");
    db.table(spaceSubmissions)[0].spaceName = "Changed space";
    db.table(spaceSubmissions)[0].submitterEmail = "changed@example.invalid";
    expect((await sendFeasibilityInvitation(9)).success).toBe(true);
    expect(mocks.send.mock.calls[0][0]).toEqual(mocks.send.mock.calls[1][0]);
    expect(mocks.send.mock.calls[0][1].idempotencyKey).toBe(
      mocks.send.mock.calls[1][1].idempotencyKey
    );
  });
  it("retries missing provider ID and thrown errors, but never exceeds 5 attempts or provider 24h window", async () => {
    const row = await create();
    mocks.send.mockResolvedValue({ data: {}, error: null });
    await sendFeasibilityInvitation(9);
    expect(row.emailStatus).toBe("FALLIDO");
    row.nextAttemptAt = new Date(0);
    mocks.send.mockRejectedValueOnce(new Error("unsafe private error"));
    await sendFeasibilityInvitation(9);
    expect(row.emailErrorCode).toBe("DELIVERY_FAILED");
    row.nextAttemptAt = new Date(0);
    row.emailAttempts = 5;
    expect(await sendFeasibilityInvitation(9)).toMatchObject({ skipped: true });
    row.emailAttempts = 1;
    row.emailFirstAttemptAt = new Date(Date.now() - RETRY_WINDOW_MS - 1);
    expect(emailCanBeClaimed(row)).toBe(false);
    expect(await sendFeasibilityInvitation(9)).toMatchObject({ skipped: true });
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });
  it("recovers an abandoned finite lease and refuses a live sending claim", async () => {
    const row = await create();
    row.emailStatus = "ENVIANDO";
    row.sendingClaimAt = new Date();
    expect(emailCanBeClaimed(row)).toBe(false);
    expect(await sendFeasibilityInvitation(9)).toMatchObject({ skipped: true });
    row.sendingClaimAt = new Date(Date.now() - CLAIM_LEASE_MS - 10);
    expect((await sendFeasibilityInvitation(9)).success).toBe(true);
  });
  it("explicit staff resend rotates token and dedup generation without removing the request", async () => {
    const row = await create();
    const original = requestToken(row);
    await sendFeasibilityInvitation(9);
    const result = await resendInvitationForSubmission(9);
    expect(result.success).toBe(true);
    expect(result.portal).not.toContain(original);
    expect(requestToken(row)).not.toBe(original);
    expect(db.table(requests)).toHaveLength(1);
    expect(row.emailGeneration).toBe(2);
    expect(mocks.send.mock.calls[1][1].idempotencyKey).toBe(
      "feasibility-invite-1-g2"
    );
    expect(frozenInvitation(row).html).toContain(result.portal);
  });
  it("revokes a deleted space outbox before contacting the provider", async () => {
    const row = await create();
    db.table(spaceSubmissions).splice(0);
    expect(await sendFeasibilityInvitation(9)).toEqual({
      success: false,
      skipped: true,
    });
    expect(row).toMatchObject({
      emailStatus: "FALLIDO",
      emailErrorCode: "SPACE_REMOVED",
      nextAttemptAt: null,
      sendingClaimAt: null,
      sendingClaimId: null,
    });
    expect(row.revokedAt).toBeInstanceOf(Date);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(await processPendingFeasibilityInvitations()).toEqual({
      processed: 0,
      accepted: 0,
    });
  });
  it("processes only existing outbox entries in bounded batches of 20, never unsigned/legacy records", async () => {
    expect(await processPendingFeasibilityInvitations()).toEqual({
      processed: 0,
      accepted: 0,
    });
    for (let id = 1; id <= 25; id++) {
      if (id !== submission.id)
        db.table(spaceSubmissions).push({ ...submission, id });
      await ensureFeasibilityRequest(db, {
        ...submission,
        id,
        code: `UNIT-${id}`,
      });
    }
    expect(await processPendingFeasibilityInvitations()).toEqual({
      processed: 20,
      accepted: 20,
    });
    expect(mocks.send).toHaveBeenCalledTimes(20);
    expect(
      db.table(requests).filter(row => row.emailStatus === "PENDIENTE")
    ).toHaveLength(5);
  });
});
