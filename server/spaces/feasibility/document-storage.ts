import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { storageGet, storagePut } from "../../storage";
import {
  FEASIBILITY_MAX_FILE_BYTES,
  type FeasibilityDocumentType,
} from "../../../shared/space-feasibility";
import {
  ENCRYPTION_VERSION,
  ENVELOPE_OVERHEAD,
  encryptionKeyId,
  seal,
  sha256,
  unseal,
} from "./crypto";
import { assertFileSignature } from "./validation";
import type { SpaceFeasibilityDocument } from "../../../drizzle/space-feasibility-schema";

function context(requestId: number, type: string, hash: string): string {
  return `${requestId}/${type}/${hash}`;
}
export async function storeEncryptedDocument(
  requestId: number,
  documentType: FeasibilityDocumentType,
  bytes: Buffer
) {
  const hash = sha256(bytes);
  const envelopeKeyVersion = encryptionKeyId();
  const envelope = seal(
    bytes,
    "documents",
    context(requestId, documentType, hash)
  );
  const key = `space-feasibility/${requestId}/${randomBytes(24).toString("hex")}.enc`;
  const stored = await storagePut(key, envelope, "application/octet-stream");
  // Persist the selected key only, never the URL returned by storage.
  return {
    storageKey: stored.key,
    sha256: hash,
    encryptionVersion: ENCRYPTION_VERSION,
    envelopeKeyVersion,
  };
}
export async function readBoundedResponse(
  response: Response,
  maxBytes: number
): Promise<Buffer> {
  if (!response.ok || !response.body)
    throw new Error("FEASIBILITY_STORAGE_UNAVAILABLE");
  const length = response.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    await response.body.cancel();
    throw new Error("FEASIBILITY_STORAGE_TOO_LARGE");
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error("FEASIBILITY_STORAGE_TOO_LARGE");
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (length && total !== Number(length))
    throw new Error("FEASIBILITY_STORAGE_SIZE_MISMATCH");
  return Buffer.concat(chunks, total);
}
export async function downloadEncryptedDocument(
  document: SpaceFeasibilityDocument
): Promise<{ base64: string; fileName: string; mimeType: string }> {
  try {
    if (
      document.fileSize <= 0 ||
      document.fileSize > FEASIBILITY_MAX_FILE_BYTES ||
      document.encryptionVersion !== ENCRYPTION_VERSION ||
      document.envelopeKeyVersion !== encryptionKeyId()
    )
      throw new Error("FEASIBILITY_KEY_VERSION_MISMATCH");
    // storageGet has an internal fetch; bound that call without touching the shared helper.
    const signal = AbortSignal.timeout(15_000);
    const reference = await new Promise<Awaited<ReturnType<typeof storageGet>>>(
      (resolve, reject) => {
        const abort = () => reject(new Error("FEASIBILITY_STORAGE_TIMEOUT"));
        signal.addEventListener("abort", abort, { once: true });
        storageGet(document.storageKey)
          .then(resolve, reject)
          .finally(() => signal.removeEventListener("abort", abort));
      }
    );
    const url = new URL(reference.url);
    if (url.protocol !== "https:" || url.username || url.password)
      throw new Error("FEASIBILITY_STORAGE_INVALID_URL");
    const response = await fetch(url, { signal, redirect: "error" });
    const envelope = await readBoundedResponse(
      response,
      document.fileSize + ENVELOPE_OVERHEAD
    );
    const bytes = unseal(
      envelope,
      "documents",
      context(document.requestId, document.documentType, document.sha256)
    );
    if (bytes.length !== document.fileSize || sha256(bytes) !== document.sha256)
      throw new Error("FEASIBILITY_STORAGE_INTEGRITY_FAILED");
    assertFileSignature(bytes, document.mimeType);
    return {
      base64: bytes.toString("base64"),
      fileName: document.fileName,
      mimeType: document.mimeType,
    };
  } catch {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        "No fue posible descargar el documento protegido. Contacta al equipo EVGreen.",
    });
  }
}
