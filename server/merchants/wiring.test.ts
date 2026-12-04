import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = (name: string) => readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
describe("Registro de EVGreen Rewards", () => {
  it("aplica parser estricto antes del parser global de documentos", () => {
    const s = source("server/_core/index.ts");
    expect(s.indexOf('app.use("/api/merchant-rewards/v1", merchantRewardsApi)')).toBeLessThan(s.indexOf('app.use(express.json({ limit: "50mb" }))'));
    expect(s.match(/app.use\("\/api\/merchant-rewards\/v1"/g)).toHaveLength(1);
  });
  it("registra cron antes de SPA y conserva el cron documental", () => {
    const s = source("server/_core/index.ts");
    expect(s).toContain('app.post("/api/scheduled/merchant-rewards-jobs", merchantRewardsScheduledHandler)');
    expect(s).toContain('app.post("/api/scheduled/space-feasibility-emails", feasibilityEmailRetryHandler)');
  });
  it("incluye routers y esquemas aislados sin reemplazar roles existentes", () => {
    const routers = source("server/routers.ts"), schema = source("drizzle/schema.ts");
    expect(routers).toContain("merchantRewards: merchantRewardsRouter"); expect(routers).toContain("merchantIntegration: merchantIntegrationRouter");
    expect(schema).toContain('export * from "./merchant-rewards-schema"'); expect(schema).toContain('export * from "./merchant-integration-schema"');
  });
  it("las rutas de usuario requieren sesión y administración requiere admin", () => {
    const app = source("client/src/App.tsx");
    expect(app).toContain('<Route path="/rewards"><RewardsAuthenticatedRoute>'); expect(app).toContain('<Route path="/comercio"><RewardsAuthenticatedRoute>');
    expect(app).toMatch(/<Route path="\/admin\/merchants">\s*<ProtectedRoute allowedRoles=\{\["admin"\]\}>/);
    const publicPaths = app.match(/const PUBLIC_PATHS = \[([^\]]+)\]/)?.[1];
    expect(publicPaths).not.toContain('/rewards'); expect(publicPaths).not.toContain('/comercio');
  });
  it("no muestra overlays personales sobre caja, secretos o onboarding del comercio", () => {
    const app = source("client/src/App.tsx");
    expect(app).toContain('const isMerchantPortal = location === "/comercio"');
    expect(app).toContain('{!isMerchantPortal && isAuthenticated && <AIChatWidget />}');
    expect(app).toContain('{!isMerchantPortal && <ActiveChargingBanner />}');
    expect(app).toContain('!isMerchantPortal && !isRewardsArea && user?.role === "user"');
  });
});
