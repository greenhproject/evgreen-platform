import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { ENV } from "../../_core/env";

const MAGIC = Buffer.from("EGF1");
export const ENCRYPTION_VERSION = 1;
export const ENVELOPE_OVERHEAD = 32; // magic + 12-byte IV + 16-byte authentication tag
export const TOKEN_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

function secret(domain: string): string {
  const value =
    domain === "documents" && process.env.SPACE_FEASIBILITY_ENCRYPTION_KEY
      ? process.env.SPACE_FEASIBILITY_ENCRYPTION_KEY
      : ENV.cookieSecret;
  if (value.length < 16)
    throw new Error("FEASIBILITY_ENCRYPTION_NOT_CONFIGURED");
  return value;
}
function key(domain: string): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      secret(domain),
      "evgreen-space-feasibility-v1",
      `evgreen/feasibility/${domain}/v1`,
      32
    )
  );
}
export function encryptionKeyId(domain = "documents"): string {
  return `v1-${createHash("sha256").update(key(domain)).digest("hex").slice(0, 16)}`;
}
export function sha256(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function newAccessToken(): string {
  return randomBytes(32).toString("hex");
}
export function validTokenFormat(token: string): boolean {
  return /^[a-f0-9]{64}$/.test(token);
}

export function seal(bytes: Buffer, domain: string, context: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(domain), iv);
  cipher.setAAD(Buffer.from(`evgreen/feasibility/v1/${domain}/${context}`));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);
}
export function unseal(
  envelope: Buffer,
  domain: string,
  context: string
): Buffer {
  if (
    envelope.length < ENVELOPE_OVERHEAD ||
    !envelope.subarray(0, 4).equals(MAGIC)
  )
    throw new Error("FEASIBILITY_INVALID_ENVELOPE");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(domain),
    envelope.subarray(4, 16)
  );
  decipher.setAAD(Buffer.from(`evgreen/feasibility/v1/${domain}/${context}`));
  decipher.setAuthTag(envelope.subarray(16, 32));
  return Buffer.concat([
    decipher.update(envelope.subarray(32)),
    decipher.final(),
  ]);
}
export function encryptSecret(
  value: string,
  domain: "access-token" | "email-payload",
  context: string
): string {
  return seal(Buffer.from(value, "utf8"), domain, context).toString("base64");
}
export function decryptSecret(
  value: string,
  domain: "access-token" | "email-payload",
  context: string
): string {
  return unseal(Buffer.from(value, "base64"), domain, context).toString("utf8");
}
export function assertTokenHash(token: string, expected: string): void {
  const hash = sha256(token);
  if (
    !validTokenFormat(token) ||
    expected.length !== hash.length ||
    !timingSafeEqual(Buffer.from(hash), Buffer.from(expected))
  )
    throw new Error("FEASIBILITY_INVALID_TOKEN");
}
