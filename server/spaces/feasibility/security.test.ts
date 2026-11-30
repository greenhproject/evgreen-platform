import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  env: { cookieSecret: "unit-test-secret-only-not-real" },
  put: vi.fn(),
  get: vi.fn(),
}));
vi.mock("../../_core/env", () => ({ ENV: mocks.env }));
vi.mock("../../storage", () => ({
  storagePut: mocks.put,
  storageGet: mocks.get,
}));
import {
  assertTokenHash,
  decryptSecret,
  encryptSecret,
  encryptionKeyId,
  newAccessToken,
  seal,
  sha256,
  unseal,
} from "./crypto";
import {
  assertFileSignature,
  MAX_BASE64_LENGTH,
  sanitizeFileName,
  validateUpload,
} from "./validation";
import {
  downloadEncryptedDocument,
  readBoundedResponse,
  storeEncryptedDocument,
} from "./document-storage";
import { FEASIBILITY_MAX_FILE_BYTES } from "../../../shared/space-feasibility";

const pdf = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
);
beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.cookieSecret = "unit-test-secret-only-not-real";
  vi.stubEnv("SPACE_FEASIBILITY_ENCRYPTION_KEY", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("feasibility cryptographic boundary", () => {
  it("creates independent 256-bit secret tokens and hashes them", () => {
    const token = newAccessToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(newAccessToken()).not.toBe(token);
    expect(sha256(token)).not.toBe(token);
    expect(() => assertTokenHash(token, sha256(token))).not.toThrow();
    expect(() => assertTokenHash(newAccessToken(), sha256(token))).toThrow();
  });
  it("encrypts tokens with separated domains and context, never a plaintext fallback", () => {
    const token = newAccessToken();
    const encoded = encryptSecret(token, "access-token", "7");
    expect(encoded).not.toContain(token);
    expect(decryptSecret(encoded, "access-token", "7")).toBe(token);
    expect(() => decryptSecret(encoded, "email-payload", "7")).toThrow();
    expect(() => decryptSecret(encoded, "access-token", "8")).toThrow();
    mocks.env.cookieSecret = "short";
    expect(() => encryptSecret(token, "access-token", "7")).toThrow(
      "NOT_CONFIGURED"
    );
    vi.stubEnv(
      "SPACE_FEASIBILITY_ENCRYPTION_KEY",
      "separate-unit-test-document-secret"
    );
    expect(() => seal(pdf, "documents", "7")).not.toThrow();
    expect(() => encryptSecret(token, "access-token", "7")).toThrow();
  });
  it("uses fresh IVs, rejects tampering, cross-request decryption and rotation", () => {
    const first = seal(pdf, "documents", "1");
    const second = seal(pdf, "documents", "1");
    expect(first.equals(second)).toBe(false);
    expect(first.includes(pdf)).toBe(false);
    expect(unseal(first, "documents", "1")).toEqual(pdf);
    expect(() => unseal(first, "documents", "2")).toThrow();
    first[first.length - 1] ^= 1;
    expect(() => unseal(first, "documents", "1")).toThrow();
    const keyId = encryptionKeyId();
    mocks.env.cookieSecret += "rotated";
    expect(encryptionKeyId()).not.toBe(keyId);
  });
});
describe("feasibility strict upload boundary", () => {
  it("accepts real PDF bytes and sanitizes names rather than paths or extensions", () => {
    const validated = validateUpload({
      base64: pdf.toString("base64"),
      mimeType: "application/pdf",
      fileName: "../../<id>.exe",
    });
    expect(validated.bytes).toEqual(pdf);
    expect(validated.fileName).toBe("id.pdf");
    expect(sanitizeFileName("..\\identity.svg", "image/jpeg")).toBe(
      "identity.jpg"
    );
  });
  it.each([
    "data:application/pdf;base64,AAAA",
    "AA A",
    "AAAA\n",
    "AB==",
    "AAAA===",
    "!!!!",
    "",
  ])("rejects noncanonical base64 %s", value => {
    expect(() =>
      validateUpload({
        base64: value,
        mimeType: "application/pdf",
        fileName: "x.pdf",
      })
    ).toThrow();
  });
  it("rejects spoofed MIME, SVG, HTML, Office, executable and active PDF content", () => {
    for (const data of [
      "<html>hello</html>",
      "<svg></svg>",
      "PK\u0003\u0004office",
      "MZexecutable",
    ])
      expect(() =>
        assertFileSignature(Buffer.from(data), "application/pdf")
      ).toThrow();
    expect(() => assertFileSignature(pdf, "image/jpeg")).toThrow();
    expect(() => assertFileSignature(pdf, "text/html")).toThrow();
    expect(() =>
      assertFileSignature(
        Buffer.from("%PDF-1.7\n /JavaScript (alert()) \n%%EOF"),
        "application/pdf"
      )
    ).toThrow();
    expect(() =>
      assertFileSignature(Buffer.from("%PDF-1.7\ntruncated"), "application/pdf")
    ).toThrow();
  });
  it("accepts valid PNG/JPEG markers and rejects invalid dimensions/end markers", () => {
    const jpeg = Buffer.from([255, 216, 255, 224, 0, 2, 255, 217]);
    expect(() => assertFileSignature(jpeg, "image/jpeg")).not.toThrow();
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1kAAAAASUVORK5CYII=",
      "base64"
    );
    expect(() => assertFileSignature(png, "image/png")).not.toThrow();
    png.writeUInt32BE(0, 16);
    expect(() => assertFileSignature(png, "image/png")).toThrow();
  });
  it("enforces 10MB before decoding and at the decoded byte boundary", () => {
    const bytes = Buffer.alloc(FEASIBILITY_MAX_FILE_BYTES, 32);
    pdf.copy(bytes);
    Buffer.from("%%EOF").copy(bytes, bytes.length - 5);
    expect(
      validateUpload({
        base64: bytes.toString("base64"),
        mimeType: "application/pdf",
        fileName: "x",
      }).bytes.length
    ).toBe(FEASIBILITY_MAX_FILE_BYTES);
    expect(() =>
      validateUpload({
        base64: Buffer.alloc(FEASIBILITY_MAX_FILE_BYTES + 1).toString("base64"),
        mimeType: "application/pdf",
        fileName: "x",
      })
    ).toThrow();
    expect(() =>
      validateUpload({
        base64: "A".repeat(MAX_BASE64_LENGTH + 4),
        mimeType: "application/pdf",
        fileName: "x",
      })
    ).toThrow();
  });
});
describe("feasibility protected storage", () => {
  it("uploads only encrypted octet-stream and downloads from the persisted key without returning URLs", async () => {
    mocks.put.mockImplementation(async (key: string) => ({
      key,
      url: "https://never-expose.example/object",
    }));
    const metadata = await storeEncryptedDocument(7, "RECIBO_ENERGIA", pdf);
    expect(mocks.put.mock.calls[0][1]).not.toEqual(pdf);
    expect(mocks.put.mock.calls[0][2]).toBe("application/octet-stream");
    expect(metadata).not.toHaveProperty("url");
    mocks.get.mockResolvedValue({
      key: metadata.storageKey,
      url: "https://private-store.example/envelope",
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(mocks.put.mock.calls[0][1]));
    vi.stubGlobal("fetch", fetchMock);
    const result = await downloadEncryptedDocument({
      id: 1,
      requestId: 7,
      documentType: "RECIBO_ENERGIA",
      fileSize: pdf.length,
      fileName: "energy.pdf",
      mimeType: "application/pdf",
      ...metadata,
    } as any);
    expect(mocks.get).toHaveBeenCalledWith(metadata.storageKey);
    expect(result).toEqual({
      base64: pdf.toString("base64"),
      fileName: "energy.pdf",
      mimeType: "application/pdf",
    });
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });
  it("bounds content-length, streaming bytes and size mismatches", async () => {
    await expect(
      readBoundedResponse(
        new Response("123", { headers: { "content-length": "999" } }),
        10
      )
    ).rejects.toThrow("TOO_LARGE");
    await expect(
      readBoundedResponse(new Response("123456"), 5)
    ).rejects.toThrow("TOO_LARGE");
    await expect(
      readBoundedResponse(
        new Response("123", { headers: { "content-length": "4" } }),
        10
      )
    ).rejects.toThrow("MISMATCH");
  });
});
