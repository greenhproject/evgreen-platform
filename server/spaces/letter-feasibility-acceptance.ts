import { TRPCError } from "@trpc/server";
import { and, eq, isNull } from "drizzle-orm";
import { spaceSubmissions, spaceStatusHistory } from "../../drizzle/schema";
import { ensureFeasibilityRequest } from "./feasibility/service";

type Submission = typeof spaceSubmissions.$inferSelect;
type Signature = {
  signedAt: Date;
  signerName: string;
  signerDocument: string;
  clientIp: string;
  userAgent: string;
  pdfUrl: string;
  pdfKey: string;
};

/** Un único ganador persiste firma, historia y outbox; ningún correo se envía en la transacción. */
export async function commitLetterAcceptance(db: any, submission: Submission, signature: Signature) {
  const signedAt = signature.signedAt.toISOString().slice(0, 19).replace("T", " ");
  return db.transaction(async (tx: any) => {
    const result = await tx.update(spaceSubmissions).set({
      spaceStatus: "letter_accepted",
      letterAcceptedAt: signedAt,
      letterSignerName: signature.signerName,
      letterSignerDocument: signature.signerDocument,
      letterSignerIp: signature.clientIp,
      letterSignerUserAgent: signature.userAgent,
      ...(signature.pdfUrl ? { signedLetterPdfUrl: signature.pdfUrl, signedLetterPdfKey: signature.pdfKey } : {}),
    }).where(and(
      eq(spaceSubmissions.id, submission.id),
      eq(spaceSubmissions.spaceStatus, "letter_sent"),
      isNull(spaceSubmissions.letterAcceptedAt),
    ));
    const header = Array.isArray(result) ? result[0] : result;
    if (Number(header?.affectedRows) !== 1) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Esta carta ya fue aceptada o cambió de estado. Actualiza la página." });
    }
    await tx.insert(spaceStatusHistory).values({
      submissionId: submission.id,
      fromStatus: "letter_sent",
      toStatus: "letter_accepted",
      changedById: null,
      changedByRole: "external_signer",
      note: `Carta de intención firmada por ${signature.signerName}.`,
      createdAt: signedAt,
    });
    return ensureFeasibilityRequest(tx, {
      ...submission,
      spaceStatus: "letter_accepted",
      letterAcceptedAt: signedAt,
    }, signature.signedAt);
  });
}
