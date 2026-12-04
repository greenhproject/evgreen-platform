import express, { type NextFunction, type Request, type Response } from "express";
import { TRPCError } from "@trpc/server";
import { ZodError } from "zod";
import { executeMerchantAPI, type IntegrationAction } from "./integration-runtime";
import { merchantOpenAPI, merchantPostman, merchantQuickstart } from "./docs";

const statuses: Partial<Record<TRPCError["code"], number>> = { BAD_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, PRECONDITION_FAILED: 412, TOO_MANY_REQUESTS: 429, SERVICE_UNAVAILABLE: 503 };
export function merchantAPIError(error: unknown): { status: number; body: { error: { code: string; message: string } } } {
  if (error instanceof ZodError) return { status: 400, body: { error: { code: "INVALID_INPUT", message: "Datos inválidos; consulta el esquema OpenAPI" } } };
  if (error instanceof TRPCError && statuses[error.code]) return { status: statuses[error.code]!, body: { error: { code: error.code, message: error.message } } };
  return { status: 500, body: { error: { code: "INTERNAL_ERROR", message: "No fue posible completar la operación; reintenta con la misma Idempotency-Key" } } };
}
export const merchantRewardsApi = express.Router();
merchantRewardsApi.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Content-Type-Options", "nosniff"); next(); });
merchantRewardsApi.get("/health", (_req, res) => res.json({ service: "evgreen-merchant-rewards", version: "1", status: "ok", environments: ["TEST", "LIVE"] }));
merchantRewardsApi.get("/docs/openapi.json", (_req, res) => res.json(merchantOpenAPI));
merchantRewardsApi.get("/docs/postman.json", (_req, res) => { res.setHeader("Content-Disposition", 'attachment; filename="evgreen-merchant-rewards.postman.json"'); res.json(merchantPostman); });
merchantRewardsApi.get("/docs/quickstart.md", (_req, res) => { res.type("text/markdown").send(merchantQuickstart); });
merchantRewardsApi.use(express.json({ limit: "16kb", strict: true }));
function endpoint(action: IntegrationAction) {
  return async (req: Request, res: Response, _next: NextFunction) => {
    try {
      const result = await executeMerchantAPI(req.headers.authorization, action, req.body || {}, req.params.id, req.get("Idempotency-Key"));
      res.status(action === "request" ? 201 : 200).json(result);
    } catch (error) { const failure = merchantAPIError(error); if (failure.status === 429) res.setHeader("Retry-After", "60"); res.status(failure.status).json(failure.body); }
  };
}
merchantRewardsApi.get("/me", endpoint("me"));
merchantRewardsApi.get("/benefits", endpoint("benefits"));
merchantRewardsApi.post("/redemptions", endpoint("request"));
merchantRewardsApi.get("/redemptions/:id", endpoint("get"));
merchantRewardsApi.post("/redemptions/:id/confirm", endpoint("confirm"));
merchantRewardsApi.post("/redemptions/:id/cancel", endpoint("cancel"));
merchantRewardsApi.post("/redemptions/:id/reverse", endpoint("reverse"));
merchantRewardsApi.post("/sandbox/authorize", endpoint("authorize"));
merchantRewardsApi.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const sizeError = (error as { type?: string })?.type === "entity.too.large";
  res.status(sizeError ? 413 : 400).json({ error: { code: sizeError ? "BODY_TOO_LARGE" : "INVALID_JSON", message: "Cuerpo JSON inválido o demasiado grande" } });
});
export default merchantRewardsApi;
