import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import http from "http";
import {
  CANONICAL_OPERATIONAL_ORIGIN,
  getOperationalNavigationTarget,
} from "../../shared/operational-origin";
import { registerOperationalOriginRedirect } from "./operational-origin";

const operationalFamilies = [
  "/c",
  "/map",
  "/station",
  "/charging",
  "/wallet",
  "/history",
  "/reservations",
  "/profile",
  "/rewards",
  "/comercio",
  "/support",
  "/assistant",
  "/settings",
  "/scan",
  "/start-charge",
  "/charging-waiting",
  "/charging-monitor",
  "/overstay",
  "/charging-summary",
  "/user",
  "/vehicles",
  "/subscription",
  "/soc-accuracy",
  "/admin",
  "/investor",
  "/engineer",
  "/technician",
  "/host",
  "/org",
  "/staff",
  "/gestor",
  "/advertiser",
];

const publicPaths = [
  "/",
  "/landing",
  "/partners",
  "/saas",
  "/ads",
  "/postula-tu-espacio",
  "/cotizacion/opaque-token",
  "/carta-intencion/opaque-token",
  "/factibilidad/opaque-token",
  "/crowdfunding",
  "/crowdfunding/project",
  "/investors",
  "/investors/project",
  "/terms",
  "/privacy",
  "/contact",
  "/api/auth/callback",
  "/api/auth/claim",
  "/api/auth/mobile-token",
  "/api/health",
  "/api/trpc/user.me",
  "/api/wallet",
  "/ocpp/station",
  "/manus-storage/file",
  "/assets/app.js",
  "/unknown",
  "/Login",
  "/api/auth/login/other",
  "/login/other",
];

const untrustedHosts = [
  "app.evgreen.lat",
  "APP.EVGREEN.LAT:443",
  "localhost",
  "localhost:3000",
  "127.0.0.1",
  "preview.evgreen.lat",
  "staging.evgreen.lat",
  "evil.example",
  "evgreen.lat.evil.example",
  "evil-evgreen.lat",
  "notwww.evgreen.lat",
  "evgreen.lat.",
  "evgreen.lat:80",
  "evgreen.lat:444",
  "evgreen.lat:443:443",
  "https://evgreen.lat",
  "user@evgreen.lat",
  "evgreen.lat@evil.example",
  "evgreen.lat,app.evgreen.lat",
  "evgreen.lat, evgreen.lat",
  "evgreen.lat app.evgreen.lat",
  "evgreen.lat/",
  "evgreen.lat?x=1",
  "evgreen.lat#x",
  "",
];

const unsafePaths = [
  "wallet",
  "https://evil.example/wallet",
  "//evil.example/wallet",
  "///wallet",
  "/wallet\\evil",
  "/wallet/../admin",
  "/wallet/./history",
  "/wallet/..",
  "/wallet/%2e%2e/admin",
  "/wallet/%2E/history",
  "/wallet/.%2e/admin",
  "/wallet/%252e%252e/admin",
  "/wallet/%25252e%25252e/admin",
  "/wallet/%2f%2fevil.example",
  "/wallet/%252f%252fevil.example",
  "/wallet/%5cevil",
  "/wallet/%255cevil",
  "/%2fwallet",
  "/wallet/\u0000",
  "/wallet/\n",
  "/wallet/\u007f",
  "/wallet/%0a",
  "/wallet/%250d",
  "/wallet/%C2%85",
  "/wallet?token=secret",
  "/wallet#token=secret",
  "/wallet/%E0%A4%A",
];

const credentials = [
  "token",
  "access_token",
  "id_token",
  "refresh_token",
  "auth_token",
  "authorization",
  "jwt",
  "cookie",
  "session",
  "session_token",
  "sk",
  "state",
];

const authQueries = [
  "platform=mobile",
  "platform=native",
  "platform=android",
  "platform=ios",
  "platform=capacitor",
  "PLATFORM=MoBiLe",
  "sk=",
  "token=native-secret",
  "state=oauth-state",
  "access_token=secret",
  "id_token=secret",
  "code=oauth-code",
  "nonce=oauth-nonce",
  "code_challenge=challenge",
  "client_id=client",
  "redirect_uri=evgreen%3A%2F%2Fauth",
  "scope=openid",
  "auth_error=callback_failed",
  "error=access_denied",
  "%73tate=encoded",
  "%2573tate=nested-encoded",
];

function target(pathname: string, search = "", hash = "") {
  return getOperationalNavigationTarget({
    hostname: "evgreen.lat",
    pathname,
    search,
    hash,
  });
}

describe("política compartida de origen operativo", () => {
  it("expone el único origen canónico autorizado", () => {
    expect(CANONICAL_OPERATIONAL_ORIGIN).toBe("https://app.evgreen.lat");
  });

  it.each([
    "evgreen.lat",
    "www.evgreen.lat",
    "EVGREEN.LAT",
    "WwW.EvGrEeN.LaT",
    "evgreen.lat:443",
    "www.evgreen.lat:443",
  ])("acepta solamente el host comercial exacto %s", hostname => {
    expect(
      getOperationalNavigationTarget({ hostname, pathname: "/wallet" })
    ).toBe(`${CANONICAL_OPERATIONAL_ORIGIN}/wallet`);
  });

  it.each([
    ...untrustedHosts,
    " evgreen.lat",
    "evgreen.lat ",
    "evgreen.lat\n",
    "evgreen.lat\t",
    "evgreen.lat\u0000",
  ])("rechaza el host no confiable %j", hostname => {
    expect(
      getOperationalNavigationTarget({ hostname, pathname: "/wallet" })
    ).toBeNull();
  });

  it.each(operationalFamilies)(
    "acepta la ruta y descendientes de %s sin confundir prefijos",
    pathname => {
      expect(target(pathname)).toBe(
        `${CANONICAL_OPERATIONAL_ORIGIN}${pathname}`
      );
      expect(target(`${pathname}/detail/123`)).toBe(
        `${CANONICAL_OPERATIONAL_ORIGIN}${pathname}/detail/123`
      );
      expect(target(`${pathname}-public`)).toBeNull();
      expect(target(`${pathname}s`)).toBeNull();
    }
  );

  it.each(["/login", "/api/auth/login"])(
    "redirige la entrada web limpia %s",
    pathname => {
      expect(target(pathname)).toBe(
        `${CANONICAL_OPERATIONAL_ORIGIN}${pathname}`
      );
      expect(
        target(pathname, "?platform=web&next=https%3A%2F%2Fevil.example")
      ).toBe(`${CANONICAL_OPERATIONAL_ORIGIN}${pathname}?platform=web`);
    }
  );

  it.each(publicPaths)("mantiene local la ruta pública o API %s", pathname => {
    expect(target(pathname, "?code=qr-code")).toBeNull();
  });

  it.each(unsafePaths)("rechaza el pathname inseguro %j", pathname => {
    expect(target(pathname)).toBeNull();
  });

  it("conserva los identificadores QR, duplicados y codificación exacta", () => {
    const search =
      "?code=EVG%2fA%20B&connector=2&evseId=001&code=second%2Bvalue&label=a+b&opaque=a=b";
    expect(target("/c/qr", search, "#connector-2")).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/c/qr${search}#connector-2`
    );
  });

  it("preserva id, code y otros parámetros normales sin convertirlos en credenciales", () => {
    expect(
      target(
        "/station/123",
        "?id=42&code=qr&connector=1&evseId=99&tab=map",
        "#details"
      )
    ).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/station/123?id=42&code=qr&connector=1&evseId=99&tab=map#details`
    );
  });

  it.each(credentials)(
    "omite la credencial %s en query y fragmento",
    credential => {
      expect(
        target(
          "/wallet",
          `?id=7&${credential}=secret&code=qr`,
          `#${credential}=secret&section=balance`
        )
      ).toBe(`${CANONICAL_OPERATIONAL_ORIGIN}/wallet?id=7&code=qr`);
    }
  );

  it("omite variantes de nombres, escapes y todas las credenciales duplicadas", () => {
    expect(
      target(
        "/wallet",
        "?TOKEN=one&accessToken=two&%74oken=three&%2574oken=four&session-token=five&code=qr"
      )
    ).toBe(`${CANONICAL_OPERATIONAL_ORIGIN}/wallet?code=qr`);
  });

  it.each([
    "#access_token=secret",
    "#section?token=secret",
    "#%61ccess_token%3Dsecret",
    "#section?STATE=secret",
    "#token=",
    "#sessionToken=secret",
  ])("omite todo el fragmento de autenticación %s", hash => {
    expect(target("/wallet", "?id=1", hash)).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/wallet?id=1`
    );
  });

  it.each([
    "#balance",
    "details",
    "#tab=history&code=qr",
    "#charging%20details",
  ])("conserva el fragmento normal %s", hash => {
    expect(target("/wallet", "", hash)).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/wallet${hash.startsWith("#") ? hash : `#${hash}`}`
    );
  });

  it.each(["#token=secret\n", "#details%0d%0a", "#details\\other"])(
    "descarta el fragmento inválido %j",
    hash => {
      expect(target("/wallet", "", hash)).toBe(
        `${CANONICAL_OPERATIONAL_ORIGIN}/wallet`
      );
    }
  );

  it.each(authQueries)(
    "no interrumpe entradas de autenticación en curso: %s",
    search => {
      for (const pathname of ["/login", "/api/auth/login"]) {
        expect(target(pathname, `?${search}`)).toBeNull();
      }
    }
  );

  it("no interrumpe autenticación en el fragmento de las entradas de login", () => {
    expect(target("/login", "", "#access_token=secret")).toBeNull();
    expect(target("/api/auth/login", "", "#state=oauth-state")).toBeNull();
  });

  it("la raíz sólo se traslada con authenticatedHome explícitamente verdadero", () => {
    expect(target("/")).toBeNull();
    expect(
      getOperationalNavigationTarget({
        hostname: "evgreen.lat",
        pathname: "/",
        authenticatedHome: false,
      })
    ).toBeNull();
    expect(
      getOperationalNavigationTarget({
        hostname: "evgreen.lat",
        pathname: "/",
        authenticatedHome: true,
        search: "?tab=map",
        hash: "#welcome",
      })
    ).toBe(`${CANONICAL_OPERATIONAL_ORIGIN}/?tab=map#welcome`);
    expect(
      getOperationalNavigationTarget({
        hostname: "app.evgreen.lat",
        pathname: "/",
        authenticatedHome: true,
      })
    ).toBeNull();
  });

  it.each([
    "auth_error=callback_failed",
    "state=oauth-state",
    "code=oauth-code",
    "error=access_denied",
    "sk=secret",
  ])("mantiene local la raíz autenticada con estado/error OAuth %s", search => {
    expect(
      getOperationalNavigationTarget({
        hostname: "evgreen.lat",
        pathname: "/",
        authenticatedHome: true,
        search: `?${search}`,
      })
    ).toBeNull();
  });

  it("mantiene local la raíz autenticada con credenciales en el fragmento", () => {
    expect(
      getOperationalNavigationTarget({
        hostname: "evgreen.lat",
        pathname: "/",
        authenticatedHome: true,
        hash: "#access_token=secret",
      })
    ).toBeNull();
  });

  it("omite destinos de retorno y nunca cambia el origen a uno controlado por la URL", () => {
    const result = target(
      "/wallet",
      "?next=https%3A%2F%2Fevil.example&returnTo=%2F%2Fevil.example&redirect_uri=https%3A%2F%2Fevil.example&code=qr&url=https%3A%2F%2Fevil.example"
    );
    expect(result).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/wallet?code=qr&url=https%3A%2F%2Fevil.example`
    );
    expect(new URL(result!).origin).toBe(CANONICAL_OPERATIONAL_ORIGIN);
  });

  it.each([
    "?code=qr\r\nX-Test:evil",
    "?next=x#token=secret",
    "?code=qr\\evil",
  ])("rechaza una query estructuralmente insegura %j", search => {
    expect(target("/c", search)).toBeNull();
  });
});

describe("middleware HTTP de origen operativo", () => {
  const app = express();
  const server = http.createServer(app);
  let baseUrl = "";

  beforeAll(async () => {
    registerOperationalOriginRedirect(app);
    app.use((req, res) => {
      res.setHeader("X-Local-Handler", "untouched");
      res
        .status(200)
        .json({ method: req.method, originalUrl: req.originalUrl });
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (typeof address !== "object" || address === null)
      throw new Error("Missing HTTP test address");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close(error => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  });

  function request(pathname: string, options: RequestInit = {}) {
    return fetch(`${baseUrl}${pathname}`, {
      redirect: "manual",
      ...options,
      headers: { "X-Original-Host": "evgreen.lat", ...options.headers },
    });
  }

  function expectLocal(response: globalThis.Response) {
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-local-handler")).toBe("untouched");
    expect(response.headers.get("cache-control")).toBeNull();
    expect(response.headers.get("referrer-policy")).toBeNull();
  }

  function rawRequest(pathname: string, headers: string[]) {
    return new Promise<{
      status: number;
      headers: http.IncomingHttpHeaders;
      body: string;
    }>((resolve, reject) => {
      const url = new URL(baseUrl);
      const req = http.request(
        {
          hostname: url.hostname,
          port: url.port,
          path: pathname,
          method: "GET",
          headers,
        },
        res => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", chunk => {
            body += chunk;
          });
          res.on("end", () =>
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body })
          );
        }
      );
      req.on("error", reject);
      req.end();
    });
  }

  it.each(operationalFamilies)(
    "redirige GET de familia %s y añade fragmento vacío antiherencia",
    async pathname => {
      const response = await request(`${pathname}/detail`);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(
        `${CANONICAL_OPERATIONAL_ORIGIN}${pathname}/detail#`
      );
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(response.headers.get("x-local-handler")).toBeNull();
    }
  );

  it.each(["/login", "/api/auth/login"])(
    "redirige únicamente la entrada web limpia %s",
    async pathname => {
      const response = await request(pathname);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(
        `${CANONICAL_OPERATIONAL_ORIGIN}${pathname}#`
      );
    }
  );

  it("HEAD devuelve 302 fijo y headers de seguridad sin body", async () => {
    const response = await request(
      "/charging/123?code=qr&connector=2&evseId=99",
      { method: "HEAD" }
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/charging/123?code=qr&connector=2&evseId=99#`
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await response.text()).toBe("");
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "deja pasar %s sin modificar",
    async method => {
      const response = await request("/wallet?token=local-secret", { method });
      expectLocal(response);
      expect(await response.json()).toEqual({
        method,
        originalUrl: "/wallet?token=local-secret",
      });
    }
  );

  it.each(publicPaths)("deja pasar la ruta pública/API %s", async pathname => {
    const response = await request(`${pathname}?code=local&token=untouched`);
    expectLocal(response);
    expect(await response.json()).toEqual({
      method: "GET",
      originalUrl: `${pathname}?code=local&token=untouched`,
    });
  });

  it.each(operationalFamilies)(
    "no confunde el prefijo de %s con otra ruta",
    async pathname => {
      expectLocal(await request(`${pathname}-public`));
    }
  );

  it.each(untrustedHosts.filter(Boolean))(
    "no redirige X-Original-Host no confiable %s",
    async hostname => {
      expectLocal(
        await request("/wallet", { headers: { "X-Original-Host": hostname } })
      );
    }
  );

  it.each([
    "www.evgreen.lat",
    "EVGREEN.LAT",
    "evgreen.lat:443",
    "WWW.EVGREEN.LAT:443",
  ])("acepta el único X-Original-Host válido %s", async hostname => {
    const response = await request("/map", {
      headers: { "X-Original-Host": hostname },
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/map#`
    );
  });

  it.each([
    {},
    { Host: "evgreen.lat" },
    { "X-Forwarded-Host": "evgreen.lat" },
    { Forwarded: "host=evgreen.lat;proto=https" },
    {
      Host: "evgreen.lat",
      "X-Forwarded-Host": "evgreen.lat",
      Forwarded: "host=evgreen.lat",
    },
    {
      Host: "evgreen.lat",
      "X-Original-Host": "app.evgreen.lat",
      "X-Forwarded-Host": "evgreen.lat",
    },
  ])("no usa fallback a Host/Forwarded: %j", async headers => {
    const response = await fetch(`${baseUrl}/wallet`, {
      redirect: "manual",
      headers: headers as Record<string, string>,
    });
    expectLocal(response);
  });

  it("rechaza dos cabeceras X-Original-Host incluso si ambas son iguales", async () => {
    const response = await rawRequest("/wallet", [
      "Host",
      "evgreen.lat",
      "X-Original-Host",
      "evgreen.lat",
      "x-original-host",
      "evgreen.lat",
    ]);
    expect(response.status).toBe(200);
    expect(response.headers.location).toBeUndefined();
    expect(response.headers["x-local-handler"]).toBe("untouched");
  });

  it.each(authQueries)(
    "conserva intacta autenticación nativa/OAuth %s",
    async query => {
      for (const pathname of ["/login", "/api/auth/login"]) {
        const response = await request(`${pathname}?${query}`);
        expectLocal(response);
        expect(await response.json()).toEqual({
          method: "GET",
          originalUrl: `${pathname}?${query}`,
        });
      }
    }
  );

  it("conserva QR exacto sin normalizar req.originalUrl", async () => {
    const query =
      "?code=EVG%2fA%20B&connector=2&evseId=001&code=second%2Bvalue&label=a+b&opaque=a=b";
    const response = await request(`/c/qr${query}`);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/c/qr${query}#`
    );
  });

  it("no traslada cookies, bearer tokens ni credenciales de query", async () => {
    const query = credentials.map(key => `${key}=secret-${key}`).join("&");
    const response = await request(`/wallet?id=42&${query}&code=qr`, {
      headers: {
        Cookie: "session=cookie-secret",
        Authorization: "Bearer bearer-secret",
      },
    });
    const location = response.headers.get("location");
    expect(response.status).toBe(302);
    expect(location).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/wallet?id=42&code=qr#`
    );
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("authorization")).toBeNull();
    expect(await response.text()).not.toContain("secret");
    expect(new URL(location!).origin).toBe(CANONICAL_OPERATIONAL_ORIGIN);
  });

  it("neutraliza herencia de fragmentos OAuth con un '#' explícito", async () => {
    const response = await request(
      "/wallet#access_token=secret&state=oauth-state"
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/wallet#`
    );
    expect(response.headers.get("location")).not.toContain("secret");
  });

  it("ignora retorno malicioso y mantiene el destino fijo", async () => {
    const response = await request(
      "/wallet?next=https%3A%2F%2Fevil.example&returnTo=%2F%2Fevil.example&redirect_uri=https%3A%2F%2Fevil.example&code=qr"
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${CANONICAL_OPERATIONAL_ORIGIN}/wallet?code=qr#`
    );
  });

  it.each([
    "/wallet/../admin",
    "/wallet/%2e%2e/admin",
    "/wallet/%252e%252e/admin",
    "/wallet/%2f%2fevil.example",
    "/wallet/%5cevil",
    "//evil.example/wallet",
    "/wallet/%0a",
    "https://evil.example/wallet",
  ])(
    "rechaza request-target inseguro sin normalización de Fetch %s",
    async pathname => {
      const response = await rawRequest(pathname, [
        "Host",
        "evgreen.lat",
        "X-Original-Host",
        "evgreen.lat",
      ]);
      expect(response.status).toBe(200);
      expect(response.headers.location).toBeUndefined();
      expect(response.headers["x-local-handler"]).toBe("untouched");
    }
  );

  it("no infiere raíz autenticada desde cookies o Authorization", async () => {
    const response = await request("/?tab=map", {
      headers: { Cookie: "session=local", Authorization: "Bearer local" },
    });
    expectLocal(response);
  });

  it("deja el error callback de la raíz en el manejador local", async () => {
    const response = await request(
      "/?auth_error=callback_failed&state=original"
    );
    expectLocal(response);
    expect(await response.json()).toEqual({
      method: "GET",
      originalUrl: "/?auth_error=callback_failed&state=original",
    });
  });
});
