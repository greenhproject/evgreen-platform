import { describe, expect, it } from "vitest";
import { createDrizzleRewardStore, REWARDS_TRANSACTION_CONFIG } from "./service-repository";
function strictAdapterDb() {
  const configs: unknown[] = []; const operations: string[] = []; let locked = false;
  const tx = {
    select() { let locking = false; const chain: any = { from: () => chain, where: () => chain, $dynamic: () => chain, limit: () => chain, orderBy: () => chain,
      for(mode: string) { expect(mode).toBe("update"); locking = true; return chain; },
      then(resolve: (v: unknown) => void) { operations.push(locking ? "current-lock" : "plain-read"); if (locking) { locked = true; resolve([{ id: 2 }]); } else resolve([{ id: 2, points: locked ? "300" : "500" }]); }
    }; return chain; },
  };
  const db = { async transaction(work: (tx: unknown) => unknown, config: unknown) { configs.push(config); if (JSON.stringify(config) !== JSON.stringify(REWARDS_TRANSACTION_CONFIG)) throw new Error("Unsafe transaction snapshot isolation"); return work(tx); } };
  return { store: createDrizzleRewardStore(async () => db as any), configs, operations };
}
describe("Drizzle reward adapter isolated contract", () => {
  it("requires read committed and current user lock before rereading committed balances", async () => {
    const f = strictAdapterDb();
    const result = await f.store.transaction(async repo => { const before = await repo.select("loyaltyPoints", { userId: 2 }); await repo.lock("users", 2); const after = await repo.select("loyaltyPoints", { userId: 2 }); return { before: before[0].points, after: after[0].points }; });
    expect(result).toEqual({ before: "500", after: "300" }); expect(f.configs).toEqual([{ isolationLevel: "read committed", accessMode: "read write" }]); expect(f.operations).toEqual(["plain-read", "current-lock", "plain-read"]);
  });
  it("fails closed without a database and never uses global DB when injected", async () => {
    const store = createDrizzleRewardStore(async () => null); await expect(store.transaction(async () => true)).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
  it("bounds deadlock retries to three transaction attempts", async () => {
    let count = 0; const db = { transaction: async () => { count++; throw { code: "ER_LOCK_DEADLOCK", message: "private SQL secret" }; } };
    const store = createDrizzleRewardStore(async () => db as any); await expect(store.transaction(async () => true)).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR", message: "No fue posible completar la operación de recompensas" }); expect(count).toBe(3);
  });
  it("retries one transaction after deadlock, not just one failed statement", async () => {
    let count = 0; const db = { transaction: async (work: any) => { if (++count === 1) throw { cause: { code: "ER_LOCK_DEADLOCK" } }; return work({}); } };
    const store = createDrizzleRewardStore(async () => db as any); expect(await store.transaction(async () => "committed")).toBe("committed"); expect(count).toBe(2);
  });
  it("sanitizes duplicate driver/SQL messages", async () => {
    const store = createDrizzleRewardStore(async () => ({ transaction: async () => { throw { code: "ER_DUP_ENTRY", message: "customerCode=private-secret" }; } }) as any);
    await expect(store.transaction(async () => true)).rejects.toMatchObject({ code: "CONFLICT", message: "La operación ya existe; utiliza su misma clave de idempotencia" });
  });
});
