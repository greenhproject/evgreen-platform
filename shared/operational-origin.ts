export const CANONICAL_OPERATIONAL_ORIGIN = "https://app.evgreen.lat";

const AUTH_ENTRY_PATHS = new Set(["/login", "/api/auth/login"]);

const OPERATIONAL_PATH_FAMILIES = [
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

// Normalize spelling as well as case so access_token and accessToken are both
// removed. QR identifiers (code, connector, evseId) are deliberately not here.
const CREDENTIAL_PARAMETERS = new Set([
  "token",
  "accesstoken",
  "idtoken",
  "refreshtoken",
  "authtoken",
  "authorization",
  "jwt",
  "cookie",
  "session",
  "sessiontoken",
  "sk",
  "state",
]);

const RETURN_PARAMETERS = new Set(["next", "returnto", "redirecturi"]);
const AUTH_FLOW_PARAMETERS = new Set([
  ...CREDENTIAL_PARAMETERS,
  "code",
  "nonce",
  "codeverifier",
  "codechallenge",
  "codechallengemethod",
  "clientid",
  "responsetype",
  "scope",
  "audience",
  "error",
  "errordescription",
  "autherror",
  "redirecturi",
  "responsemode",
  "loginhint",
  "prompt",
]);

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/;

/** Decode defensively, including nested escapes that could conceal traversal. */
function decodeNavigationValue(value: string): string | null {
  let decoded = value;
  for (let depth = 0; depth < 8; depth += 1) {
    if (!/%[0-9a-f]{2}/i.test(decoded)) return decoded;
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) return decoded;
      decoded = next;
    } catch {
      return null;
    }
  }
  return /%[0-9a-f]{2}/i.test(decoded) ? null : decoded;
}

function isSafePathname(pathname: string): boolean {
  const decoded = decodeNavigationValue(pathname);
  if (decoded === null) return false;

  for (const candidate of [pathname, decoded]) {
    if (
      !candidate.startsWith("/") ||
      candidate.startsWith("//") ||
      candidate.includes("\\") ||
      candidate.includes("?") ||
      candidate.includes("#") ||
      CONTROL_CHARACTERS.test(candidate) ||
      candidate.split("/").some(segment => segment === "." || segment === "..")
    ) {
      return false;
    }
  }

  // Encoded separators must not change the route's segment boundaries.
  return (
    !/%(?:2f|5c)/i.test(pathname) &&
    pathname.split("/").length === decoded.split("/").length
  );
}

function normalizeParameterName(name: string): string {
  const decoded = decodeNavigationValue(name);
  return (decoded ?? name).toLowerCase().replace(/[_-]/g, "");
}

function fragmentParameters(hash: string): URLSearchParams[] {
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  const decoded = decodeNavigationValue(fragment) ?? fragment;
  const questionMark = decoded.indexOf("?");
  return [
    new URLSearchParams(decoded),
    ...(questionMark >= 0
      ? [new URLSearchParams(decoded.slice(questionMark + 1))]
      : []),
  ];
}

function isPendingAuth(parameters: URLSearchParams): boolean {
  for (const [key, value] of parameters) {
    const name = normalizeParameterName(key);
    if (AUTH_FLOW_PARAMETERS.has(name)) return true;
    if (
      name === "platform" &&
      ["mobile", "native", "android", "ios", "capacitor"].includes(
        value.toLowerCase()
      )
    ) {
      return true;
    }
  }
  return false;
}

function sanitizeSearch(search: string): string {
  const query = search.startsWith("?") ? search.slice(1) : search;
  // Keep untouched query components byte-for-byte: QR codes may depend on
  // encoding, duplicate identifiers, ordering, or values containing '='.
  const kept = query.split("&").filter(component => {
    const key = new URLSearchParams(component).keys().next().value;
    if (key === undefined) return false;
    const name = normalizeParameterName(key);
    return !CREDENTIAL_PARAMETERS.has(name) && !RETURN_PARAMETERS.has(name);
  });
  return kept.length > 0 ? `?${kept.join("&")}` : "";
}

function sanitizeHash(hash: string): string {
  if (!hash || CONTROL_CHARACTERS.test(hash) || hash.includes("\\")) return "";
  const decoded = decodeNavigationValue(hash);
  if (
    decoded === null ||
    CONTROL_CHARACTERS.test(decoded) ||
    decoded.includes("\\")
  ) {
    return "";
  }
  if (
    fragmentParameters(hash).some(parameters =>
      Array.from(parameters.keys()).some(key =>
        CREDENTIAL_PARAMETERS.has(normalizeParameterName(key))
      )
    )
  ) {
    return "";
  }
  return hash.startsWith("#") ? hash : `#${hash}`;
}

/**
 * Move only operational navigation from the two marketing hosts. This is not
 * an authentication transfer: credentials and dynamic return URLs never move.
 */
export function getOperationalNavigationTarget(input: {
  hostname: string;
  pathname: string;
  search?: string;
  hash?: string;
  authenticatedHome?: boolean;
}): string | null {
  if (
    /\s/.test(input.hostname) ||
    CONTROL_CHARACTERS.test(input.hostname) ||
    !/^(?:www\.)?evgreen\.lat(?::443)?$/i.test(input.hostname)
  ) {
    return null;
  }
  if (!isSafePathname(input.pathname)) return null;

  // Wouter decodifica URI y su parser no distingue mayúsculas. Clasificar igual
  // evita montar operación por /Map o /m%61p; el destino conserva la ruta cruda.
  const routePath = decodeURI(input.pathname).toLowerCase();
  const isAuthEntry = AUTH_ENTRY_PATHS.has(routePath);
  const isOperational = OPERATIONAL_PATH_FAMILIES.some(
    path => routePath === path || routePath.startsWith(`${path}/`)
  );
  if (
    !isAuthEntry &&
    !isOperational &&
    !(input.pathname === "/" && input.authenticatedHome === true)
  ) {
    return null;
  }

  const search = input.search ?? "";
  const hash = input.hash ?? "";
  if (CONTROL_CHARACTERS.test(search) || /[#\\]/.test(search)) return null;

  // Leave native and already-started OAuth flows on their existing endpoint.
  if (
    (isAuthEntry || input.pathname === "/") &&
    (isPendingAuth(
      new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
    ) ||
      fragmentParameters(hash).some(isPendingAuth))
  ) {
    return null;
  }

  return `${CANONICAL_OPERATIONAL_ORIGIN}${input.pathname}${sanitizeSearch(search)}${sanitizeHash(hash)}`;
}
