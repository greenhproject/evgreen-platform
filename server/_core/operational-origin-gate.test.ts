import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import ts from "typescript";

const runtime = vi.hoisted(() => ({
  path: "/start-charge",
  native: false,
  auth: { isAuthenticated: false, loading: false },
}));
vi.mock("wouter", () => ({ useLocation: () => [runtime.path, vi.fn()] }));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => runtime.auth }));
vi.mock("@/const", () => ({ isCapacitorNative: () => runtime.native }));

import { OperationalOriginGate, redirectLegacyOperationalEntry } from "../../client/src/components/OperationalOriginGate";

let childMounts = 0;
function Operation() {
  childMounts++;
  return React.createElement("div", null, "OPERATION_MOUNTED");
}
function render() {
  return renderToStaticMarkup(React.createElement(OperationalOriginGate, null, React.createElement(Operation)));
}
let replace: ReturnType<typeof vi.fn>;
let meta: { content: string };
function setLocation(hostname: string, pathname: string, search = "", hash = "") {
  runtime.path = pathname;
  replace = vi.fn();
  vi.stubGlobal("window", { location: { hostname, pathname, search, hash, replace } });
}

beforeEach(() => {
  childMounts = 0;
  runtime.native = false;
  runtime.auth = { isAuthenticated: false, loading: false };
  meta = { content: "strict-origin-when-cross-origin" };
  vi.stubGlobal("React", React);
  vi.stubGlobal("document", { querySelector: () => meta });
  setLocation("evgreen.lat", "/start-charge");
});
afterEach(() => vi.unstubAllGlobals());

describe("barrera real antes de montar operación", () => {
  it.each(["/start-charge", "/map", "/reservations", "/wallet", "/admin/stations", "/c/RE0731E14HDG0222", "/Map", "/m%61p", "/Wallet", "/%61dmin/stations"])("bloquea hijos en %s aun antes de ejecutar el efecto", (path) => {
    setLocation("evgreen.lat", path);
    expect(render()).toContain("Abriendo la aplicación EVGreen");
    expect(childMounts).toBe(0);
  });
  it.each(["/landing", "/investors", "/postula-tu-espacio", "/cotizacion/public-token", "/carta-intencion/public-token", "/factibilidad/public-token"])("mantiene %s en origen", (path) => {
    setLocation("evgreen.lat", path);
    expect(render()).toContain("OPERATION_MOUNTED");
    expect(childMounts).toBe(1);
  });
  it.each(["app.evgreen.lat", "localhost", "evgreen-staging.up.railway.app", "preview.manus.computer", "evgreen.lat.evil.example"])("no convierte %s en producción ni crea bucle", (host) => {
    setLocation(host, "/start-charge");
    expect(render()).toContain("OPERATION_MOUNTED");
  });
  it("conserva la plataforma nativa", () => {
    runtime.native = true;
    expect(render()).toContain("OPERATION_MOUNTED");
    expect(redirectLegacyOperationalEntry()).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });
  it("espera exclusivamente la comprobación de sesión en la raíz legado", () => {
    setLocation("evgreen.lat", "/");
    runtime.auth.loading = true;
    expect(render()).toContain("Cargando EVGreen");
    expect(childMounts).toBe(0);
  });
  it("deja landing anónima al resolver auth.me sin usuario", () => {
    setLocation("evgreen.lat", "/");
    expect(render()).toContain("OPERATION_MOUNTED");
  });
  it("no monta RoleBasedRedirect ni banners cuando la raíz está autenticada", () => {
    setLocation("evgreen.lat", "/");
    runtime.auth.isAuthenticated = true;
    expect(render()).toContain("Abriendo la aplicación EVGreen");
    expect(childMounts).toBe(0);
  });
  it("el bootstrap redirige antes de montar y no inyecta credenciales", () => {
    setLocation("www.evgreen.lat", "/start-charge", "?code=RE0731E14HDG0222&connector=selection&token=SECRET", "#details");
    expect(redirectLegacyOperationalEntry()).toBe(true);
    expect(replace).toHaveBeenCalledWith("https://app.evgreen.lat/start-charge?code=RE0731E14HDG0222&connector=selection#details");
    expect(meta.content).toBe("no-referrer");
    expect(childMounts).toBe(0);
  });
  it("crea referrer policy si no existía antes de navegar", () => {
    const created: Record<string, unknown> = {};
    const appendChild = vi.fn();
    vi.stubGlobal("document", { querySelector: () => null, createElement: () => created, head: { appendChild } });
    expect(redirectLegacyOperationalEntry()).toBe(true);
    expect(created).toEqual({ name: "referrer", content: "no-referrer" });
    expect(appendChild).toHaveBeenCalledWith(created);
  });
  it("protege secretos del fragmento y no cambia callbacks móviles", () => {
    setLocation("evgreen.lat", "/map", "", "#access_token=SECRET");
    expect(redirectLegacyOperationalEntry()).toBe(true);
    expect(replace).toHaveBeenCalledWith("https://app.evgreen.lat/map");
    setLocation("evgreen.lat", "/api/auth/login", "?platform=mobile&sk=SECRET");
    expect(redirectLegacyOperationalEntry()).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("integración de arranque sin ejecutar el servidor principal", () => {
  it("aplica el guard antes del montaje web y como padre de App en la raíz React", () => {
    const main = fs.readFileSync(new URL("../../client/src/main.tsx", import.meta.url), "utf8");
    const source = ts.createSourceFile("main.tsx", main, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let wrapsApp = false;
    let guardedWeb = false;
    const visit = (node: ts.Node) => {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "OperationalOriginGate") {
        wrapsApp = node.children.some(child => ts.isJsxSelfClosingElement(child) && child.tagName.getText(source) === "App");
      }
      if (ts.isIfStatement(node) && node.expression.getText(source) === "!isNative" && ts.isBlock(node.thenStatement)) {
        const statements = node.thenStatement.statements;
        guardedWeb = ts.isIfStatement(statements[0]) && statements[0].expression.getText(source) === "redirectLegacyOperationalEntry()" &&
          ts.isReturnStatement(statements[0].thenStatement) && statements[1].getText(source).includes("mountReact()");
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    expect(wrapsApp).toBe(true);
    expect(guardedWeb).toBe(true);
  });
  it("registra middleware antes de OAuth y mantiene el timeout OCPP", () => {
    const source = fs.readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(source.indexOf("registerOperationalOriginRedirect(app)")).toBeLessThan(source.indexOf("registerAuth0Routes(app)"));
    expect(source).toContain("server.timeout = 0");
    expect(source).toContain('app.use(\n    "/api/trpc"');
  });
});
