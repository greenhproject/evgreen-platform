import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { sdk } from "../_core/sdk";
import { getDb } from "../db";
import { merchantRewardsAutomation } from "../../drizzle/merchant-integration-schema";
import { processMerchantIntegrationJobs } from "./integration-events";
import { processMerchantRewardsExpiry } from "./service";

/** No timers: the platform invokes a persisted, authenticated task UID. */
export async function merchantRewardsScheduledHandler(req: Request, res: Response) {
  let taskUid: string | undefined;
  try {
    let user;
    try { user = await sdk.authenticateRequest(req); }
    catch { return res.status(403).json({ error: "cron-only" }); }
    if (!user.isCron || !user.taskUid) return res.status(403).json({ error: "cron-only" });
    taskUid = user.taskUid;
    const db = await getDb();
    if (!db) throw new Error("DATABASE_UNAVAILABLE");
    const [configuration] = await db.select().from(merchantRewardsAutomation)
      .where(eq(merchantRewardsAutomation.scheduleCronTaskUid, taskUid)).limit(1);
    if (!configuration) return res.json({ ok: true, skipped: "orphan", taskUid });
    const expiry = await processMerchantRewardsExpiry({ limit: 50 });
    const events = await processMerchantIntegrationJobs();
    return res.json({ ok: true, taskUid, expiry, events });
  } catch {
    console.error("[MerchantRewards] No fue posible procesar vencimientos y eventos pendientes.");
    return res.status(500).json({ error: "No fue posible procesar las operaciones pendientes de comercios", timestamp: new Date().toISOString() });
  }
}
