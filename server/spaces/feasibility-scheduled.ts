import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { sdk } from "../_core/sdk";
import { getDb } from "../db";
import { spaceFeasibilityAutomation } from "../../drizzle/space-feasibility-schema";
import { processPendingFeasibilityInvitations } from "./feasibility/service";

export async function feasibilityEmailRetryHandler(req: Request, res: Response) {
  let taskUid: string | undefined;
  try {
    let user;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
      return res.status(403).json({ error: "cron-only" });
    }
    if (!user.isCron || !user.taskUid) return res.status(403).json({ error: "cron-only" });
    taskUid = user.taskUid;
    const db = await getDb();
    if (!db) throw new Error("Database unavailable");
    const [configuration] = await db.select().from(spaceFeasibilityAutomation)
      .where(eq(spaceFeasibilityAutomation.scheduleCronTaskUid, taskUid)).limit(1);
    if (!configuration) return res.json({ ok: true, skipped: "orphan", taskUid });
    const result = await processPendingFeasibilityInvitations();
    return res.json({ ok: true, taskUid, ...result });
  } catch {
    // No SQL, parámetros, tokens ni datos de clientes en la respuesta de cron.
    console.error("[Feasibility] Falló el procesamiento de invitaciones pendientes.");
    return res.status(500).json({ error: "No fue posible procesar los correos documentales pendientes", context: { url: req.path, taskUid }, timestamp: new Date().toISOString() });
  }
}
