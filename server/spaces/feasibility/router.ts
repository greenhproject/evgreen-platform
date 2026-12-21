import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { protectedProcedure, publicProcedure, router } from "../../_core/trpc";
import { canManageSpaceAdministration } from "../pipeline-access";
import {
  FEASIBILITY_ALLOWED_MIME_TYPES,
  FEASIBILITY_APPLICANT_TYPES,
  FEASIBILITY_DOCUMENT_TYPES,
} from "../../../shared/space-feasibility";
import { MAX_BASE64_LENGTH } from "./validation";
import * as portal from "./portal";
import { resendInvitationForSubmission } from "./service";
import { gridAuthorizationFieldsSchema } from "../../../shared/space-grid-authorization";
import * as authorization from "./grid-authorization-service";

const token = z.string().regex(/^[a-f0-9]{64}$/);
const documentId = z.number().int().positive();
const submissionId = z.number().int().positive();
function safeInternalError() {
  return new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message:
      "No fue posible completar la operación. Intenta nuevamente o contacta al equipo EVGreen.",
  });
}
const safePublicProcedure = publicProcedure.use(async ({ next }) => {
  try {
    const result = await next();
    // tRPC converts unknown thrown failures into INTERNAL_SERVER_ERROR before returning.
    if (
      !result.ok &&
      result.error.code === "INTERNAL_SERVER_ERROR" &&
      result.error.cause &&
      !(result.error.cause instanceof TRPCError)
    )
      throw safeInternalError();
    return result;
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw safeInternalError();
  }
});
const safeProtectedProcedure = protectedProcedure.use(async ({ next }) => {
  try {
    const result = await next();
    if (
      !result.ok &&
      result.error.code === "INTERNAL_SERVER_ERROR" &&
      result.error.cause &&
      !(result.error.cause instanceof TRPCError)
    )
      throw safeInternalError();
    return result;
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw safeInternalError();
  }
});
const staffProcedure = safeProtectedProcedure.use(({ ctx, next }) => {
  if (!canManageSpaceAdministration(ctx.user.role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Se requiere rol de administrador o staff.",
    });
  return next({ ctx });
});
export const feasibilityRouter = router({
  getPortal: safePublicProcedure
    .input(z.object({ token }))
    .mutation(({ input }) => portal.getPortal(input.token)),
  getAuthorizationDraft: safePublicProcedure
    .input(z.object({ token }).strict())
    .mutation(({ input }) => authorization.getAuthorizationDraft(input.token)),
  downloadAuthorizationTemplate: safePublicProcedure
    .input(z.object({
      token,
      applicantType: z.enum(FEASIBILITY_APPLICANT_TYPES),
      fields: gridAuthorizationFieldsSchema,
      confirmed: z.literal(true),
    }).strict())
    .mutation(({ input }) => authorization.downloadAuthorizationTemplate(input)),
  setApplicantType: safePublicProcedure
    .input(
      z.object({ token, applicantType: z.enum(FEASIBILITY_APPLICANT_TYPES) })
    )
    .mutation(({ input }) =>
      portal.setApplicantType(input.token, input.applicantType)
    ),
  uploadDocument: safePublicProcedure
    .input(
      z.object({
        token,
        documentType: z.enum(FEASIBILITY_DOCUMENT_TYPES),
        fileName: z.string().min(1).max(255),
        mimeType: z.enum(FEASIBILITY_ALLOWED_MIME_TYPES),
        base64: z.string().min(1).max(MAX_BASE64_LENGTH),
        privacyConsent: z.literal(true),
      })
    )
    .mutation(({ input }) => portal.uploadDocument(input)),
  submitDocuments: safePublicProcedure
    .input(z.object({ token, privacyConsent: z.literal(true) }))
    .mutation(({ input }) =>
      portal.submitDocuments(input.token, input.privacyConsent)
    ),
  downloadPublicDocument: safePublicProcedure
    .input(z.object({ token, documentId }))
    .mutation(({ input }) =>
      portal.downloadPublicDocument(input.token, input.documentId)
    ),
  getRequest: staffProcedure
    .input(z.object({ submissionId }))
    .query(({ input }) => portal.getRequest(input.submissionId)),
  resendInvitation: staffProcedure
    .input(z.object({ submissionId }))
    .mutation(({ input }) => resendInvitationForSubmission(input.submissionId)),
  downloadDocument: staffProcedure
    .input(z.object({ documentId }))
    .mutation(({ input }) => portal.downloadDocument(input.documentId)),
  reviewDocument: staffProcedure
    .input(
      z.object({
        documentId,
        status: z.enum(["APROBADO", "RECHAZADO"]),
        note: z.string().max(2000).optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      portal.reviewDocument(
        input.documentId,
        input.status,
        input.note,
        ctx.user.id
      )
    ),
});
