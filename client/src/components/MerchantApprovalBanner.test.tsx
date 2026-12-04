import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const m = vi.hoisted(() => ({ auth: true, data: [] as any[], query: vi.fn() }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ isAuthenticated: m.auth }) }));
vi.mock("@/lib/trpc", () => ({ trpc: { merchantRewards: { myRedemptions: { useQuery: (_: unknown, options: any) => { m.query(options); return { data: m.data }; } } } } }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => <a href={href} {...props}>{children}</a> }));
import { MerchantApprovalBanner } from "./MerchantApprovalBanner";
beforeEach(() => { m.auth = true; m.data = []; vi.clearAllMocks(); });
describe("Aviso de autorización", () => {
  it("no expone solicitudes sin sesión", () => {
    m.auth = false; m.data = [{ status: "REQUESTED", expiresAt: Date.now() + 10000 }];
    expect(renderToStaticMarkup(<MerchantApprovalBanner />)).toBe(""); expect(m.query).toHaveBeenCalledWith(expect.objectContaining({ enabled: false, refetchInterval: false }));
  });
  it("no consulta ni muestra banners en carga o soporte", () => {
    m.data = [{ status: "REQUESTED", expiresAt: Date.now() + 10000 }];
    expect(renderToStaticMarkup(<MerchantApprovalBanner visible={false} />)).toBe(""); expect(m.query).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });
  it("no muestra operaciones aplicadas, autorizadas ni vencidas", () => {
    m.data = [{ status: "REQUESTED", expiresAt: Date.now() - 1 }, { status: "APPLIED", expiresAt: Date.now() + 10000 }, { status: "RESERVED", expiresAt: Date.now() + 10000 }];
    expect(renderToStaticMarkup(<MerchantApprovalBanner />)).toBe("");
  });
  it("dirige a una revisión explícita sin autorizar por sí mismo", () => {
    m.data = [{ status: "REQUESTED", expiresAt: Date.now() + 10000 }];
    const html = renderToStaticMarkup(<MerchantApprovalBanner />);
    expect(html).toContain('href="/rewards"'); expect(html).toContain("No se ha descontado tu saldo"); expect(html).not.toContain("position:fixed");
  });
});
