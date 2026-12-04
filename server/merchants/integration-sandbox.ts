import { randomUUID } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { merchantIntegrationSandbox, type SandboxRedemption, type SandboxState } from "../../drizzle/merchant-integration-schema";
import { canonicalJSON, sha256 } from "./integration-security";

export const sandboxBenefit = { id: 1, title: "Beneficio DEMO (sin valor comercial)", points: 100, valueCop: 5000, minPurchaseCop: 10000, stock: 10, funding: "MERCHANT", active: true } as const;
export const initialSandboxState = (): SandboxState => ({ balance: 1000, reserved: 0, stock: 10, redemptions: [], operations: {} });
export type SandboxOperation = { operation: "request"; input: { benefitId: number; customerCode: string; purchaseCop: number; orderReference: string } } | { operation: "authorize" | "confirm" | "cancel" | "reverse"; input: { id: string; reason?: string; customerCode?: string } } | { operation: "get"; input: { id: string } };
function fail(message: string): never { throw new TRPCError({ code: "CONFLICT", message }); }
export function expireSandbox(state: SandboxState, now: number): void {
  for (const r of state.redemptions) if ((r.status === "REQUESTED" || r.status === "RESERVED") && r.expiresAt <= now) {
    if (r.status === "RESERVED") { state.reserved -= r.points; state.stock++; }
    r.status = "EXPIRED";
  }
}
/** Reducer used by both REST TEST and diagnostic tests. State copies/serialization isolate retry snapshots. */
export function applySandboxOperation(state: SandboxState, merchantId: number, action: SandboxOperation, idempotencyKey: string, now = Date.now()): SandboxRedemption {
  expireSandbox(state, now);
  const operationKey = `${action.operation}:${idempotencyKey}`, hash = sha256(canonicalJSON(action));
  if (action.operation !== "get") {
    if (idempotencyKey.length < 8 || idempotencyKey.length > 100) throw new TRPCError({ code: "BAD_REQUEST", message: "Idempotency-Key de 8 a 100 caracteres requerido" });
    const previous = state.operations[operationKey];
    if (previous) { if (previous.hash !== hash) fail("IDEMPOTENCY_PAYLOAD_CHANGED"); return structuredClone(previous.result); }
    if (Object.keys(state.operations).length >= 500 || state.redemptions.length >= 100) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "SANDBOX_LIMIT_REACHED" });
  }
  let r: SandboxRedemption;
  if (action.operation === "request") {
    const input = action.input;
    if (input.customerCode !== "DEMO" || input.benefitId !== 1 || input.purchaseCop < sandboxBenefit.minPurchaseCop) throw new TRPCError({ code: "BAD_REQUEST", message: "TEST sólo admite DEMO, beneficio 1 y compra mínima COP 10000" });
    if (state.redemptions.some(r => r.orderReference === input.orderReference && ["REQUESTED", "RESERVED", "APPLIED"].includes(r.status))) fail("ORDER_ALREADY_ACTIVE");
    r = { ...input, customerCode: "DEMO", id: randomUUID(), merchantId, environment: "TEST", points: 100, valueCop: 5000, status: "REQUESTED", expiresAt: now + 300000, createdAt: now, appliedAt: null, reason: null };
    state.redemptions.push(r);
  } else {
    const found = state.redemptions.find(r => r.id === action.input.id);
    if (!found) throw new TRPCError({ code: "NOT_FOUND", message: "SANDBOX_REDEMPTION_NOT_FOUND" });
    r = found;
    switch (action.operation) {
      case "get": return structuredClone(r);
      case "authorize":
        if (action.input.customerCode !== "DEMO") throw new TRPCError({ code: "FORBIDDEN", message: "DEMO_APPROVAL_REQUIRED" });
        if (r.status !== "REQUESTED") fail("REQUESTED_REQUIRED");
        if (state.balance - state.reserved < r.points || state.stock < 1) fail("INSUFFICIENT_POINTS_OR_STOCK");
        state.reserved += r.points; state.stock--; r.status = "RESERVED"; break;
      case "confirm":
        if (r.status !== "RESERVED") fail("CUSTOMER_APPROVAL_REQUIRED_OR_EXPIRED");
        state.reserved -= r.points; state.balance -= r.points; r.status = "APPLIED"; r.appliedAt = now; break;
      case "cancel":
        if (r.status !== "REQUESTED" && r.status !== "RESERVED") fail("CANNOT_CANCEL_USE_REVERSE");
        if (r.status === "RESERVED") { state.reserved -= r.points; state.stock++; }
        r.status = "CANCELLED"; r.reason = action.input.reason || "Cancelado en TEST"; break;
      case "reverse":
        if (r.status !== "APPLIED") fail("APPLIED_REQUIRED");
        state.balance += r.points; state.stock++; r.status = "REVERSED"; r.reason = action.input.reason || "Reversado en TEST"; break;
    }
  }
  state.operations[operationKey] = { hash, result: structuredClone(r) };
  return structuredClone(r);
}
export async function runSandboxOperation(merchantId: number, keyId: string, action: SandboxOperation, idempotencyKey: string): Promise<SandboxRedemption> {
  const db = await getDb(); if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Servicio no disponible" });
  const id = `${merchantId}:${keyId}`, now = Date.now();
  return db.transaction(async tx => {
    await tx.insert(merchantIntegrationSandbox).values({ id, merchantId, keyId, state: initialSandboxState(), expiresAt: now + 86400000 }).onDuplicateKeyUpdate({ set: { id: sql`${merchantIntegrationSandbox.id}` } });
    const [row] = await tx.select().from(merchantIntegrationSandbox).where(and(eq(merchantIntegrationSandbox.id, id), eq(merchantIntegrationSandbox.merchantId, merchantId))).for("update");
    const state = row.expiresAt <= now ? initialSandboxState() : row.state;
    const result = applySandboxOperation(state, merchantId, action, idempotencyKey, now);
    await tx.update(merchantIntegrationSandbox).set({ state, expiresAt: now + 86400000 }).where(eq(merchantIntegrationSandbox.id, id));
    return result;
  });
}
export async function deleteSandboxForKey(merchantId: number, keyId: string): Promise<void> {
  const db = await getDb(); if (!db) return;
  await db.delete(merchantIntegrationSandbox).where(and(eq(merchantIntegrationSandbox.merchantId, merchantId), eq(merchantIntegrationSandbox.keyId, keyId)));
}

export async function readSandboxEvidence(merchantId: number, keyId: string): Promise<{ balance: number; reserved: number; stock: number }> {
  const db = await getDb(); if (!db) throw new Error("SANDBOX_UNAVAILABLE");
  const [row] = await db.select().from(merchantIntegrationSandbox).where(and(eq(merchantIntegrationSandbox.merchantId, merchantId), eq(merchantIntegrationSandbox.keyId, keyId))).limit(1);
  if (!row) throw new Error("SANDBOX_NOT_FOUND");
  return { balance: row.state.balance, reserved: row.state.reserved, stock: row.state.stock };
}
