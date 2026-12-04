import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { Resolver } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { ENV } from "../_core/env";

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
export function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalJSON((value as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(value);
}
function encryptionKey(): Buffer {
  if (ENV.cookieSecret.length < 32) throw new Error("INTEGRATION_SECRET_NOT_CONFIGURED");
  return Buffer.from(hkdfSync("sha256", ENV.cookieSecret, "EVGreen/merchant-rewards/v1", "webhook-secrets/aes256gcm", 32));
}
export function encryptWebhookSecret(secret: string, merchantId: number): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(String(merchantId)));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}
export function decryptWebhookSecret(value: string, merchantId: number): string {
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("INVALID_ENCRYPTED_SECRET");
  const cipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  cipher.setAAD(Buffer.from(String(merchantId))); cipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([cipher.update(Buffer.from(data, "base64url")), cipher.final()]).toString("utf8");
}
export function hmac(secret: string, value: string): string { return createHmac("sha256", secret).update(value).digest("hex"); }
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y);
}
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 100 && b >= 64 && b <= 127) return false;
    if (a === 192 && (b === 168 || b === 0 || b === 88 && c === 99) || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100) || a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  if (isIP(address) === 6) {
    // Fail closed: only global-unicast 2000::/3. Mapped IPv4, NAT64, ULA, link-local,
    // multicast, loopback and transition/tunnel ranges are never permitted.
    const lower = address.toLowerCase();
    if (lower.includes(".") || lower.startsWith("2002:")) return false;
    const words = lower.split(":");
    const first = parseInt(words[0] || "0", 16), second = parseInt(words[1] || "0", 16);
    if (first < 0x2000 || first > 0x3fff) return false;
    if (first === 0x2001 && (second <= 0x1ff || second === 0xdb8)) return false;
    if (first === 0x3fff && second <= 0xfff) return false; // documentation range
    return true;
  }
  return false;
}
export function validateWebhookURL(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.port && url.port !== "443" || raw.length > 400) throw new Error("UNSAFE_WEBHOOK_URL");
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || isIP(hostname) && !isPublicAddress(hostname)) throw new Error("UNSAFE_WEBHOOK_URL");
  return url;
}
export type WebhookEnvelope = { id: string; ackChallenge: string };
export type WebhookTransport = (url: string, body: string, secret: string, timestamp: number) => Promise<boolean>;
/** Resolves ALL answers, rejects mixed/private sets, pins one address in the TLS request.
 * Native https never follows redirects. Certificate verification and original Host/SNI remain enabled.
 */
export const sendSignedWebhook: WebhookTransport = async (raw, body, secret, timestamp) => {
  const url = validateWebhookURL(raw), hostname = url.hostname.replace(/^\[|\]$/g, "");
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  const resolve = async (family: 4 | 6) => {
    try { return (await (family === 4 ? resolver.resolve4(hostname) : resolver.resolve6(hostname))).map(address => ({ address, family })); }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENODATA" || code === "ENOTFOUND") return [];
      throw new Error("WEBHOOK_DNS_FAILED");
    }
  };
  const answers = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : (await Promise.all([resolve(4), resolve(6)])).flat();
  if (!answers.length || answers.some(a => !isPublicAddress(a.address))) throw new Error("UNSAFE_WEBHOOK_DNS");
  const pinned = answers[0], event = JSON.parse(body) as WebhookEnvelope;
  return new Promise<boolean>((resolve, reject) => {
    const req = request(url, {
      method: "POST", agent: false, servername: isIP(hostname) ? undefined : hostname,
      lookup: ((_host: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) => options.all ? cb(null, [pinned]) : cb(null, pinned.address, pinned.family)) as NonNullable<Parameters<typeof request>[1]>["lookup"],
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "X-EVGreen-Event-Id": event.id, "X-EVGreen-Timestamp": String(timestamp), "X-EVGreen-Signature": `v1=${hmac(secret, `${timestamp}.${body}`)}` },
    }, res => {
      let bytes = 0; const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => { bytes += chunk.length; if (bytes > 16384) req.destroy(new Error("WEBHOOK_RESPONSE_TOO_LARGE")); else chunks.push(chunk); });
      res.on("error", reject);
      res.on("end", () => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) return resolve(false);
        try {
          const ack = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          resolve(ack.eventId === event.id && ack.challenge === event.ackChallenge && typeof ack.signature === "string" && safeEqual(ack.signature, hmac(secret, `ack.${event.id}.${event.ackChallenge}`)));
        } catch { resolve(false); }
      });
    });
    // Finite request deadline, not a periodic service/timer. DNS occurs before this with its own bound below.
    const deadline = setTimeout(() => req.destroy(new Error("WEBHOOK_TIMEOUT")), 8000);
    req.on("close", () => clearTimeout(deadline)); req.on("error", reject); req.end(body);
  });
};
