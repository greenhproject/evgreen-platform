import { TRPCError } from "@trpc/server";
import {
  FEASIBILITY_ALLOWED_MIME_TYPES,
  FEASIBILITY_MAX_FILE_BYTES,
} from "../../../shared/space-feasibility";

export const MAX_BASE64_LENGTH = Math.ceil(FEASIBILITY_MAX_FILE_BYTES / 3) * 4;
function invalid(
  message = "Adjunta un PDF, JPEG o PNG válido de máximo 10 MB."
): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}
export function sanitizeFileName(value: string, mimeType: string): string {
  const extension =
    mimeType === "application/pdf"
      ? "pdf"
      : mimeType === "image/png"
        ? "png"
        : "jpg";
  const leaf = value.replace(/\\/g, "/").split("/").pop() ?? "documento";
  const stem = leaf
    .normalize("NFKC")
    .replace(/\.[^.]*$/, "")
    .replace(/[^\p{L}\p{N}_ -]/gu, "_")
    .replace(/\s+/g, " ")
    .replace(/^[ ._-]+|[ ._-]+$/g, "")
    .slice(0, 160);
  return `${stem || "documento"}.${extension}`;
}
export function assertFileSignature(bytes: Buffer, mimeType: string): void {
  if (!FEASIBILITY_ALLOWED_MIME_TYPES.includes(mimeType as any)) invalid();
  if (mimeType === "application/pdf") {
    if (
      !/^%PDF-[12]\.[0-9][\r\n]/.test(
        bytes.subarray(0, 16).toString("latin1")
      ) ||
      !/%%EOF\s*$/.test(
        bytes.subarray(Math.max(0, bytes.length - 1024)).toString("latin1")
      )
    )
      invalid();
    // These formats are not permitted as document containers or active PDFs.
    if (
      /\/(?:JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|OpenAction)\b/i.test(
        bytes.toString("latin1")
      )
    )
      invalid(
        "El PDF debe ser un documento sin contenido ejecutable ni adjuntos."
      );
  } else if (mimeType === "image/jpeg") {
    if (
      bytes.length < 8 ||
      !bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
      !bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9]))
    )
      invalid();
  } else {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (
      bytes.length < 45 ||
      !bytes.subarray(0, 8).equals(signature) ||
      bytes.readUInt32BE(8) !== 13 ||
      bytes.subarray(12, 16).toString() !== "IHDR" ||
      bytes.readUInt32BE(16) === 0 ||
      bytes.readUInt32BE(20) === 0 ||
      !bytes
        .subarray(-12)
        .equals(Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]))
    )
      invalid();
  }
}
export function validateUpload(input: {
  base64: string;
  mimeType: string;
  fileName: string;
}): { bytes: Buffer; fileName: string } {
  if (
    !input.base64 ||
    input.base64.length > MAX_BASE64_LENGTH ||
    input.base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64)
  )
    invalid();
  const bytes = Buffer.from(input.base64, "base64");
  if (
    bytes.length === 0 ||
    bytes.length > FEASIBILITY_MAX_FILE_BYTES ||
    bytes.toString("base64") !== input.base64
  )
    invalid();
  assertFileSignature(bytes, input.mimeType);
  return { bytes, fileName: sanitizeFileName(input.fileName, input.mimeType) };
}
