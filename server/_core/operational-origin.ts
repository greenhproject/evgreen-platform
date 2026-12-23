import type { Express, Request } from "express";
import { getOperationalNavigationTarget } from "../../shared/operational-origin";

function getOriginalHost(req: Request): string | null {
  let count = 0;
  for (let index = 0; index < req.rawHeaders.length; index += 2) {
    if (req.rawHeaders[index].toLowerCase() === "x-original-host") count += 1;
  }
  if (count !== 1) return null;

  const hostname = req.headers["x-original-host"];
  return typeof hostname === "string" ? hostname : null;
}

/** Register before SPA/auth handlers; do not forward sessions or intercept APIs. */
export function registerOperationalOriginRedirect(app: Express): void {
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();

    const hostname = getOriginalHost(req);
    if (hostname === null) return next();

    // Split the original request target ourselves: req.path/query can be
    // normalized, rewritten by routers, or parsed into objects by Express.
    const originalUrl = req.originalUrl;
    if (originalUrl.includes("#")) return next();
    const queryIndex = originalUrl.indexOf("?");
    const pathname =
      queryIndex < 0 ? originalUrl : originalUrl.slice(0, queryIndex);
    const search = queryIndex < 0 ? "" : originalUrl.slice(queryIndex);
    const target = getOperationalNavigationTarget({
      hostname,
      pathname,
      search,
    });
    if (target === null) return next();

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    // HTTP never sees an incoming fragment. An explicit empty fragment prevents
    // browsers from inheriting #access_token or other credentials across hosts.
    // The client helper can preserve ordinary anchors when it can inspect them.
    res.redirect(302, `${target}#`);
  });
}
