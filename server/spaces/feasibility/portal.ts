import { and, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { spaceSubmissions } from "../../../drizzle/schema";
import {
  spaceFeasibilityDocuments as documents,
  spaceFeasibilityRequests as requests,
  type SpaceFeasibilityDocument,
  type SpaceFeasibilityRequest,
} from "../../../drizzle/space-feasibility-schema";
import {
  requiredFeasibilityDocuments,
  type FeasibilityApplicantType,
  type FeasibilityDocumentType,
  type FeasibilityPortalData,
  type FeasibilityPortalDocument,
} from "../../../shared/space-feasibility";
import { feasibilityDatabase, findRequestByToken } from "./service";
import {
  downloadEncryptedDocument,
  storeEncryptedDocument,
} from "./document-storage";
import { validateUpload } from "./validation";

export function missingDocuments(
  type: FeasibilityApplicantType | null,
  rows: SpaceFeasibilityDocument[],
  requirementsVersion = 2
): FeasibilityDocumentType[] {
  if (!type) return [];
  return requiredFeasibilityDocuments(type, requirementsVersion).filter(
    documentType =>
      !rows.some(
        row =>
          row.isCurrent === 1 &&
          row.documentType === documentType &&
          row.reviewStatus !== "RECHAZADO"
      )
  );
}
export function documentWorkflowStatus(
  request: Pick<SpaceFeasibilityRequest, "applicantType" | "submittedAt"> & { requirementsVersion?: number },
  rows: SpaceFeasibilityDocument[]
): FeasibilityPortalData["status"] {
  if (
    !request.applicantType ||
    !request.submittedAt ||
    missingDocuments(request.applicantType, rows, request.requirementsVersion ?? 1).length > 0
  )
    return "PENDIENTE";
  return requiredFeasibilityDocuments(request.applicantType, request.requirementsVersion ?? 1).every(type =>
    rows.some(
      row =>
        row.isCurrent === 1 &&
        row.documentType === type &&
        row.reviewStatus === "APROBADO"
    )
  )
    ? "COMPLETO"
    : "EN_REVISION";
}
export function publicDocument(
  row: SpaceFeasibilityDocument
): FeasibilityPortalDocument {
  return {
    id: row.id,
    documentType: row.documentType,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    version: row.version,
    reviewStatus: row.reviewStatus,
    reviewNote: row.reviewNote,
    uploadedAt: row.uploadedAt.toISOString(),
  };
}
/** Explicit whitelist: do not spread DB rows into either public or staff responses. */
export function sharedFeasibilityPortalData(
  request: SpaceFeasibilityRequest,
  submission: { id: number; spaceName: string; code: string; city: string },
  rows: SpaceFeasibilityDocument[],
  staff = false
): FeasibilityPortalData {
  const data: FeasibilityPortalData = {
    submissionId: submission.id,
    spaceName: submission.spaceName,
    code: submission.code,
    city: submission.city,
    requirementsVersion: request.requirementsVersion ?? 1,
    applicantType: request.applicantType,
    status: documentWorkflowStatus(request, rows),
    expiresAt: request.expiresAt.toISOString(),
    documents: rows.filter(row => row.isCurrent === 1).map(publicDocument),
    missingDocuments: missingDocuments(request.applicantType, rows, request.requirementsVersion ?? 1),
  };
  if (staff) {
    data.emailStatus = request.emailStatus;
    data.emailSentAt = request.emailSentAt?.toISOString() ?? null;
    data.emailAttempts = request.emailAttempts;
  }
  return data;
}
async function portalData(
  db: any,
  request: SpaceFeasibilityRequest,
  staff = false
): Promise<FeasibilityPortalData> {
  const [submission] = await db
    .select({
      id: spaceSubmissions.id,
      spaceName: spaceSubmissions.spaceName,
      code: spaceSubmissions.code,
      city: spaceSubmissions.city,
    })
    .from(spaceSubmissions)
    .where(eq(spaceSubmissions.id, request.submissionId))
    .limit(1);
  if (!submission)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Espacio no encontrado.",
    });
  const rows = await db
    .select()
    .from(documents)
    .where(and(eq(documents.requestId, request.id), eq(documents.isCurrent, 1)))
    .orderBy(desc(documents.uploadedAt));
  return sharedFeasibilityPortalData(request, submission, rows, staff);
}
export async function getPortal(token: string): Promise<FeasibilityPortalData> {
  const db = await feasibilityDatabase();
  return portalData(db, await findRequestByToken(db, token));
}
export async function getRequest(
  submissionId: number
): Promise<FeasibilityPortalData | null> {
  const db = await feasibilityDatabase();
  const [request] = await db
    .select()
    .from(requests)
    .where(eq(requests.submissionId, submissionId))
    .limit(1);
  return request ? portalData(db, request, true) : null;
}
export async function setApplicantType(
  token: string,
  applicantType: FeasibilityApplicantType
): Promise<FeasibilityPortalData> {
  const db = await feasibilityDatabase();
  return db.transaction(async tx => {
    const request = await findRequestByToken(tx, token, true);
    const rows = await tx
      .select()
      .from(documents)
      .where(eq(documents.requestId, request.id));
    const changed = { ...request, applicantType };
    const status = documentWorkflowStatus(changed, rows);
    await tx
      .update(requests)
      .set({ applicantType, status })
      .where(eq(requests.id, request.id));
    return portalData(tx, { ...changed, status });
  });
}
export type UploadDocumentInput = {
  token: string;
  documentType: FeasibilityDocumentType;
  fileName: string;
  mimeType: string;
  base64: string;
  privacyConsent: true;
};
export async function uploadDocument(
  input: UploadDocumentInput
): Promise<FeasibilityPortalData> {
  if (input.privacyConsent !== true)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Autoriza el tratamiento de los documentos para continuar.",
    });
  const db = await feasibilityDatabase();
  const request = await findRequestByToken(db, input.token);
  if (
    !request.applicantType ||
    !requiredFeasibilityDocuments(request.applicantType, request.requirementsVersion ?? 1).includes(
      input.documentType
    )
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Selecciona el tipo de solicitante y un documento requerido.",
    });
  const { bytes, fileName } = validateUpload(input);
  const encrypted = await storeEncryptedDocument(
    request.id,
    input.documentType,
    bytes
  );
  // Upload before DB transaction: storage failures never demote the previous current version.
  return db.transaction(async tx => {
    const locked = await findRequestByToken(tx, input.token, true);
    if (
      locked.id !== request.id ||
      !locked.applicantType ||
      !requiredFeasibilityDocuments(locked.applicantType, locked.requirementsVersion ?? 1).includes(
        input.documentType
      )
    )
      throw new TRPCError({
        code: "CONFLICT",
        message: "La solicitud cambió. Recarga el portal.",
      });
    const history = await tx
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.requestId, locked.id),
          eq(documents.documentType, input.documentType)
        )
      )
      .orderBy(desc(documents.version));
    const now = new Date();
    const version = (history[0]?.version ?? 0) + 1;
    await tx
      .update(documents)
      .set({ isCurrent: 0 })
      .where(
        and(
          eq(documents.requestId, locked.id),
          eq(documents.documentType, input.documentType),
          eq(documents.isCurrent, 1)
        )
      );
    await tx
      .insert(documents)
      .values({
        requestId: locked.id,
        documentType: input.documentType,
        version,
        isCurrent: 1,
        ...encrypted,
        fileName,
        mimeType: input.mimeType,
        fileSize: bytes.length,
        privacyConsentAt: now,
        uploadedAt: now,
        reviewStatus: "RECIBIDO",
      });
    await tx
      .update(requests)
      .set({ privacyConsentAt: now, status: "PENDIENTE", submittedAt: null })
      .where(eq(requests.id, locked.id));
    return portalData(tx, {
      ...locked,
      privacyConsentAt: now,
      status: "PENDIENTE",
      submittedAt: null,
    });
  });
}
export async function submitDocuments(
  token: string,
  privacyConsent: true
): Promise<FeasibilityPortalData> {
  if (privacyConsent !== true)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Autoriza el tratamiento de los documentos para continuar.",
    });
  const db = await feasibilityDatabase();
  return db.transaction(async tx => {
    const request = await findRequestByToken(tx, token, true);
    const rows = await tx
      .select()
      .from(documents)
      .where(eq(documents.requestId, request.id));
    if (
      !request.applicantType ||
      missingDocuments(request.applicantType, rows, request.requirementsVersion ?? 1).length
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Carga todos los documentos requeridos antes de enviarlos a revisión.",
      });
    const now = new Date();
    const changed = {
      ...request,
      submittedAt: request.submittedAt ?? now,
      privacyConsentAt: now,
    };
    const status = documentWorkflowStatus(changed, rows);
    await tx
      .update(requests)
      .set({ submittedAt: changed.submittedAt, privacyConsentAt: now, status })
      .where(eq(requests.id, request.id));
    return portalData(tx, { ...changed, status });
  });
}
export async function downloadPublicDocument(
  token: string,
  documentId: number
) {
  const db = await feasibilityDatabase();
  const request = await findRequestByToken(db, token);
  const [document] = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.requestId, request.id),
        eq(documents.isCurrent, 1)
      )
    )
    .limit(1);
  if (!document)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Documento no encontrado.",
    });
  return downloadEncryptedDocument(document);
}
export async function downloadDocument(documentId: number) {
  const db = await feasibilityDatabase();
  const [document] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);
  if (!document)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Documento no encontrado.",
    });
  return downloadEncryptedDocument(document);
}
export async function reviewDocument(
  documentId: number,
  status: "APROBADO" | "RECHAZADO",
  note: string | undefined,
  reviewerId: number
): Promise<FeasibilityPortalData> {
  const db = await feasibilityDatabase();
  return db.transaction(async tx => {
    const [selected] = await tx
      .select()
      .from(documents)
      .where(eq(documents.id, documentId))
      .limit(1);
    if (!selected)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Documento no encontrado.",
      });
    // Serialize with replacements, type changes and submission via the actual selected request.
    const [request] = await tx
      .select()
      .from(requests)
      .where(eq(requests.id, selected.requestId))
      .limit(1)
      .for("update");
    if (!request)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Solicitud no encontrada.",
      });
    const [current] = await tx
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.requestId, request.id),
          eq(documents.isCurrent, 1)
        )
      )
      .limit(1);
    if (!current)
      throw new TRPCError({
        code: "CONFLICT",
        message: "Este documento fue reemplazado. Revisa la versión actual.",
      });
    const now = new Date();
    const reviewNote = note?.trim() || null;
    const history = current.reviewHistory
      ? JSON.parse(current.reviewHistory)
      : [];
    if (!Array.isArray(history))
      throw new Error("FEASIBILITY_REVIEW_AUDIT_INVALID");
    history.push({
      status,
      note: reviewNote,
      reviewerId,
      at: now.toISOString(),
    });
    await tx
      .update(documents)
      .set({
        reviewStatus: status,
        reviewNote,
        reviewedBy: reviewerId,
        reviewedAt: now,
        reviewHistory: JSON.stringify(history),
      })
      .where(
        and(
          eq(documents.id, current.id),
          eq(documents.requestId, request.id),
          eq(documents.isCurrent, 1)
        )
      );
    const rows = await tx
      .select()
      .from(documents)
      .where(eq(documents.requestId, request.id));
    const workflowStatus = documentWorkflowStatus(request, rows);
    await tx
      .update(requests)
      .set({ status: workflowStatus })
      .where(eq(requests.id, request.id));
    return portalData(tx, { ...request, status: workflowStatus }, true);
  });
}
