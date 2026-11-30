import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
const html = readFileSync(new URL("../../client/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const main = readFileSync(new URL("../../client/src/main.tsx", import.meta.url), "utf8");
function filter(pathname: string) {
  const script = html.match(/<script>\s*\/\/ El portal lleva[\s\S]+?<\/script>/)?.[0].replace(/^<script>|<\/script>$/g, "");
  if (!script) throw Error("Analytics privacy hook missing");
  const window = { location: { pathname } } as any;
  runInNewContext(script, { window });
  return window.evgreenAnalyticsBeforeSend;
}
describe("privacidad y acceso público del portal documental", () => {
  it("no espera login y no redirige a Auth0 aunque la sesión anterior caduque", () => {
    expect(app.match(/const PUBLIC_PATHS = \[[^\]]+\]/)?.[0]).toContain('"/factibilidad"');
    expect(main.match(/const NO_REDIRECT_PATHS = \[[^\]]+\]/)?.[0]).toContain('"/factibilidad"');
    expect(app).toContain('<Route path="/factibilidad/:token">');
  });
  it("define el filtro antes del script de analítica y lo conecta", () => {
    expect(html.indexOf("window.evgreenAnalyticsBeforeSend")).toBeLessThan(html.indexOf('src="%VITE_ANALYTICS_ENDPOINT%/umami"'));
    expect(html).toContain('data-before-send="evgreenAnalyticsBeforeSend"');
  });
  it("cancela cualquier evento durante una ruta personal documental", () => {
    expect(filter('/factibilidad/'+'a'.repeat(64))('event', { url: '/landing' })).toBe(false);
  });
  it.each([{ url: 'https://app.evgreen.lat/factibilidad/'+'a'.repeat(64) }, { url: '/landing', referrer: 'https://app.evgreen.lat/factibilidad/'+'a'.repeat(64) }])("cancela URL y referrer personales incluso al salir del portal", payload => {
    expect(filter('/landing')('event', payload)).toBe(false);
  });
  it("mantiene intacta la analítica no documental", () => {
    const payload = { url: '/landing', referrer: 'https://search.example' };
    expect(filter('/landing')('event', payload)).toBe(payload);
  });
});
