import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import http from "node:http";
import { getOperationalNavigationTarget } from "../../shared/operational-origin";
import { registerOperationalOriginRedirect } from "./operational-origin";

const variants = ["/Map", "/m%61p", "/Wallet", "/%61dmin/stations", "/LOGIN", "/API/AUTH/LOGIN"];
describe("semántica de ruta admitida por Wouter/Express", () => {
  it.each(variants)("clasifica %s y conserva exactamente su pathname", (pathname) => {
    expect(getOperationalNavigationTarget({ hostname: "evgreen.lat", pathname })).toBe(`https://app.evgreen.lat${pathname}`);
  });
  it.each(["/Investors", "/%69nvestors", "/Mapx", "/m%2561p", "/Admin%2Fstations", "/admin/%2e%2e/map"])("no amplía ni normaliza indebidamente %s", (pathname) => {
    expect(getOperationalNavigationTarget({ hostname: "evgreen.lat", pathname })).toBeNull();
  });

  const app = express();
  const server = http.createServer(app);
  let baseUrl = "";
  beforeAll(async () => {
    registerOperationalOriginRedirect(app);
    app.use((_req, res) => res.status(200).send("KEPT"));
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  it.each(variants)("redirige %s antes de llegar a los handlers", async (pathname) => {
    const response = await fetch(baseUrl + pathname, { headers: { "X-Original-Host": "evgreen.lat" }, redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(`https://app.evgreen.lat${pathname}#`);
  });
});
