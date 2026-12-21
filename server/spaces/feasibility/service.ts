import { and, asc, eq, gt, isNull, lt, lte, or, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../../db";
import { getResendClient } from "../../email/resend-client";
import { spaceSubmissions } from "../../../drizzle/schema";
import { FEASIBILITY_REQUIREMENTS_VERSION } from "../../../shared/space-feasibility";
import {
  spaceFeasibilityRequests as requests,
  type SpaceFeasibilityRequest,
} from "../../../drizzle/space-feasibility-schema";
import {
  assertTokenHash,
  decryptSecret,
  encryptSecret,
  newAccessToken,
  sha256,
  TOKEN_LIFETIME_MS,
  validTokenFormat,
} from "./crypto";
import {
  buildInvitationPayload,
  portalUrl,
  type InvitationPayload,
} from "./email";

export type FeasibilitySubmission = {
  id: number;
  submitterEmail: string;
  spaceName: string;
  code: string;
  city?: string;
  letterAcceptedAt?: Date | string | null;
  spaceStatus?: string;
};
export const MAX_EMAIL_ATTEMPTS = 5;
export const CLAIM_LEASE_MS = 5 * 60 * 1000;
// Keep all actual provider calls strictly inside its 24h idempotency window.
export const RETRY_WINDOW_MS = 23 * 60 * 60 * 1000 + 50 * 60 * 1000;
export function affectedRows(result: any): number {
  return Number(result?.[0]?.affectedRows ?? result?.affectedRows ?? 0);
}
export async function feasibilityDatabase() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Base de datos no disponible.",
    });
  return db;
}
function tokenContext(submissionId: number): string {
  return String(submissionId);
}
function payloadContext(submissionId: number, generation: number): string {
  return `${submissionId}/${generation}`;
}
export function invitationSecrets(
  submission: FeasibilitySubmission,
  generation: number,
  now: Date,
  requirementsVersion = FEASIBILITY_REQUIREMENTS_VERSION
) {
  const token = newAccessToken();
  const url = portalUrl(token);
  return {
    token,
    url,
    tokenHash: sha256(token),
    tokenEncrypted: encryptSecret(
      token,
      "access-token",
      tokenContext(submission.id)
    ),
    emailPayloadEncrypted: encryptSecret(
      JSON.stringify(
        buildInvitationPayload(submission, token, generation, url, requirementsVersion)
      ),
      "email-payload",
      payloadContext(submission.id, generation)
    ),
    expiresAt: new Date(now.getTime() + TOKEN_LIFETIME_MS),
  };
}
export function requestToken(request: SpaceFeasibilityRequest): string {
  const token = decryptSecret(
    request.tokenEncrypted,
    "access-token",
    tokenContext(request.submissionId)
  );
  assertTokenHash(token, request.tokenHash);
  return token;
}
export function frozenInvitation(
  request: SpaceFeasibilityRequest
): InvitationPayload {
  return JSON.parse(
    decryptSecret(
      request.emailPayloadEncrypted,
      "email-payload",
      payloadContext(request.submissionId, request.emailGeneration)
    )
  );
}
/** Only call for the new signature event, or for an explicit staff resend of an old signed letter. */
export async function ensureFeasibilityRequest(
  db: any,
  submission: FeasibilitySubmission,
  signedAt?: Date | string
): Promise<{ requestId: number; token: string; url: string }> {
  const signed = signedAt ?? submission.letterAcceptedAt;
  if (!signed || !Number.isFinite(new Date(signed).getTime()))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "La carta de intención debe estar firmada.",
    });
  const now = new Date();
  const {
    token: _token,
    url: _url,
    ...secrets
  } = invitationSecrets(submission, 1, now);
  await db
    .insert(requests)
    .values({
      submissionId: submission.id,
      ...secrets,
      requirementsVersion: FEASIBILITY_REQUIREMENTS_VERSION,
      signedAt: new Date(signed),
      nextAttemptAt: now,
    })
    .onDuplicateKeyUpdate({
      set: { submissionId: sql`${requests.submissionId}` },
    });
  const [request] = await db
    .select()
    .from(requests)
    .where(eq(requests.submissionId, submission.id))
    .limit(1);
  if (!request) throw new Error("FEASIBILITY_REQUEST_NOT_CREATED");
  const token = requestToken(request);
  const payload = frozenInvitation(request);
  // Frozen URL may differ from current environment configuration; keep the original invitation stable.
  const match = payload.html.match(
    /href="(https:\/\/[^\"]+\/factibilidad\/[a-f0-9]{64})"/
  );
  return { requestId: request.id, token, url: match?.[1] ?? portalUrl(token) };
}
export function assertRequestActive(
  request: SpaceFeasibilityRequest | undefined,
  now = new Date()
): asserts request is SpaceFeasibilityRequest {
  if (
    !request ||
    request.revokedAt ||
    request.expiresAt.getTime() <= now.getTime()
  )
    throw new TRPCError({
      code: "NOT_FOUND",
      message:
        "El enlace no está disponible o ha vencido. Solicita uno nuevo al equipo EVGreen.",
    });
}
export async function findRequestByToken(
  db: any,
  token: string,
  lock = false
): Promise<SpaceFeasibilityRequest> {
  if (!validTokenFormat(token)) assertRequestActive(undefined);
  let query = db
    .select()
    .from(requests)
    .where(eq(requests.tokenHash, sha256(token)))
    .limit(1);
  if (lock) query = query.for("update");
  const [request] = await query;
  assertRequestActive(request);
  // Ordinary read after the request lock avoids reversing the staff resend lock order.
  const [submission] = await db
    .select({ id: spaceSubmissions.id })
    .from(spaceSubmissions)
    .where(eq(spaceSubmissions.id, request.submissionId))
    .limit(1);
  if (!submission)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "El espacio ya no está disponible.",
    });
  return request;
}
export function emailCanBeClaimed(
  request: SpaceFeasibilityRequest,
  now = new Date()
): boolean {
  return (
    request.emailStatus !== "ENVIADO" &&
    request.emailAttempts < MAX_EMAIL_ATTEMPTS &&
    !request.revokedAt &&
    request.expiresAt > now &&
    (!request.emailFirstAttemptAt ||
      request.emailFirstAttemptAt.getTime() >
        now.getTime() - RETRY_WINDOW_MS) &&
    (!request.nextAttemptAt || request.nextAttemptAt <= now) &&
    (request.emailStatus !== "ENVIANDO" ||
      !request.sendingClaimAt ||
      request.sendingClaimAt.getTime() <= now.getTime() - CLAIM_LEASE_MS)
  );
}
function claimConditions(now: Date) {
  return and(
    or(
      eq(requests.emailStatus, "PENDIENTE"),
      eq(requests.emailStatus, "FALLIDO"),
      and(
        eq(requests.emailStatus, "ENVIANDO"),
        or(
          isNull(requests.sendingClaimAt),
          lte(requests.sendingClaimAt, new Date(now.getTime() - CLAIM_LEASE_MS))
        )
      )
    ),
    lt(requests.emailAttempts, MAX_EMAIL_ATTEMPTS),
    isNull(requests.revokedAt),
    gt(requests.expiresAt, now),
    or(isNull(requests.nextAttemptAt), lte(requests.nextAttemptAt, now)),
    or(
      isNull(requests.emailFirstAttemptAt),
      gt(
        requests.emailFirstAttemptAt,
        new Date(now.getTime() - RETRY_WINDOW_MS)
      )
    )
  );
}
export async function claimInvitation(
  db: any,
  submissionId: number,
  now = new Date()
): Promise<SpaceFeasibilityRequest | null> {
  const claimId = newAccessToken();
  const result = await db
    .update(requests)
    .set({
      emailStatus: "ENVIANDO",
      sendingClaimId: claimId,
      sendingClaimAt: now,
      emailAttempts: sql`${requests.emailAttempts} + 1`,
      emailFirstAttemptAt: sql`COALESCE(${requests.emailFirstAttemptAt}, ${now})`,
      emailErrorCode: null,
    })
    .where(and(eq(requests.submissionId, submissionId), claimConditions(now)));
  if (affectedRows(result) !== 1) return null;
  const [request] = await db
    .select()
    .from(requests)
    .where(
      and(
        eq(requests.submissionId, submissionId),
        eq(requests.sendingClaimId, claimId)
      )
    )
    .limit(1);
  return request ?? null;
}
function providerErrorCode(error: unknown): string {
  const name = typeof error === "object" && error ? (error as any).name : null;
  return [
    "validation_error",
    "rate_limit_exceeded",
    "invalid_api_key",
    "application_error",
    "idempotency_key_in_use",
    "invalid_idempotent_request",
  ].includes(name)
    ? name
    : "DELIVERY_FAILED";
}
/** Provider acceptance is ENVIADO, not a promise of inbox delivery. Errors never escape into letter signing. */
export async function sendFeasibilityInvitation(
  submissionId: number
): Promise<{ success: boolean; skipped?: boolean }> {
  let db: Awaited<ReturnType<typeof getDb>> = null;
  let request: SpaceFeasibilityRequest | null = null;
  try {
    db = await getDb();
    if (!db) return { success: false };
    request = await claimInvitation(db, submissionId);
    if (!request) return { success: false, skipped: true };
    const [submission] = await db
      .select({ id: spaceSubmissions.id })
      .from(spaceSubmissions)
      .where(eq(spaceSubmissions.id, request.submissionId))
      .limit(1);
    if (!submission) {
      await db
        .update(requests)
        .set({
          revokedAt: new Date(),
          emailStatus: "FALLIDO",
          emailErrorCode: "SPACE_REMOVED",
          nextAttemptAt: null,
          sendingClaimAt: null,
          sendingClaimId: null,
        })
        .where(
          and(
            eq(requests.id, request.id),
            eq(requests.emailGeneration, request.emailGeneration),
            eq(requests.sendingClaimId, request.sendingClaimId!)
          )
        );
      return { success: false, skipped: true };
    }
    const payload = frozenInvitation(request);
    const client = await getResendClient();
    const generationSuffix =
      request.emailGeneration === 1 ? "" : `-g${request.emailGeneration}`;
    const options = {
      idempotencyKey: `feasibility-invite-${request.id}${generationSuffix}`,
      signal: AbortSignal.timeout(15_000),
    };
    const result = await client.emails.send(payload, options);
    if (result.error || !result.data?.id)
      throw result.error ?? new Error("PROVIDER_RESPONSE_MISSING_ID");
    const updated = await db
      .update(requests)
      .set({
        emailStatus: "ENVIADO",
        emailProviderId: result.data.id,
        emailSentAt: new Date(),
        sendingClaimId: null,
        sendingClaimAt: null,
        nextAttemptAt: null,
        emailErrorCode: null,
      })
      .where(
        and(
          eq(requests.id, request.id),
          eq(requests.emailGeneration, request.emailGeneration),
          eq(requests.sendingClaimId, request.sendingClaimId!)
        )
      );
    return { success: affectedRows(updated) === 1 };
  } catch (error) {
    if (db && request) {
      const retry =
        request.emailAttempts < MAX_EMAIL_ATTEMPTS &&
        request.emailFirstAttemptAt &&
        Date.now() < request.emailFirstAttemptAt.getTime() + RETRY_WINDOW_MS;
      await db
        .update(requests)
        .set({
          emailStatus: "FALLIDO",
          sendingClaimAt: null,
          sendingClaimId: null,
          emailErrorCode: providerErrorCode(error),
          nextAttemptAt: retry
            ? new Date(
                Date.now() + Math.min(60, 2 ** request.emailAttempts) * 60_000
              )
            : null,
        })
        .where(
          and(
            eq(requests.id, request.id),
            eq(requests.emailGeneration, request.emailGeneration),
            eq(requests.sendingClaimId, request.sendingClaimId!)
          )
        )
        .catch(() => undefined);
    }
    return { success: false };
  }
}
/** Parent durable heartbeat invokes this finite batch; no in-process scheduling or legacy-record backfill. */
export async function processPendingFeasibilityInvitations(): Promise<{
  processed: number;
  accepted: number;
}> {
  const db = await getDb();
  if (!db) return { processed: 0, accepted: 0 };
  const due = await db
    .select({ submissionId: requests.submissionId })
    .from(requests)
    .where(claimConditions(new Date()))
    .orderBy(asc(requests.nextAttemptAt))
    .limit(20);
  let cursor = 0;
  let accepted = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, due.length) }, async () => {
      while (cursor < due.length) {
        const item = due[cursor++];
        if ((await sendFeasibilityInvitation(item.submissionId)).success)
          accepted++;
      }
    })
  );
  return { processed: due.length, accepted };
}
export async function resendInvitationForSubmission(
  submissionId: number
): Promise<{ success: boolean; portal: string }> {
  const db = await feasibilityDatabase();
  const portal = await db.transaction(async tx => {
    const [submission] = await tx
      .select()
      .from(spaceSubmissions)
      .where(eq(spaceSubmissions.id, submissionId))
      .limit(1)
      .for("update");
    if (!submission)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Espacio no encontrado.",
      });
    if (!submission.letterAcceptedAt)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "La carta de intención debe estar firmada.",
      });
    const [existing] = await tx
      .select()
      .from(requests)
      .where(eq(requests.submissionId, submissionId))
      .limit(1)
      .for("update");
    if (!existing) return (await ensureFeasibilityRequest(tx, submission)).url;
    if (
      existing.emailStatus === "ENVIANDO" &&
      existing.sendingClaimAt &&
      existing.sendingClaimAt.getTime() > Date.now() - CLAIM_LEASE_MS
    )
      throw new TRPCError({
        code: "CONFLICT",
        message: "Hay un envío en curso. Intenta nuevamente en unos minutos.",
      });
    const now = new Date();
    const {
      token: _token,
      url,
      ...secrets
    } = invitationSecrets(submission, existing.emailGeneration + 1, now, existing.requirementsVersion ?? 1);
    await tx
      .update(requests)
      .set({
        ...secrets,
        revokedAt: null,
        emailGeneration: existing.emailGeneration + 1,
        emailStatus: "PENDIENTE",
        emailAttempts: 0,
        emailProviderId: null,
        emailSentAt: null,
        emailFirstAttemptAt: null,
        sendingClaimAt: null,
        sendingClaimId: null,
        emailErrorCode: null,
        nextAttemptAt: now,
      })
      .where(eq(requests.id, existing.id));
    return url;
  });
  const result = await sendFeasibilityInvitation(submissionId);
  return { success: result.success, portal };
}
