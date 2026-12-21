import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { spaceSubmissions } from "../../../drizzle/schema";
import {
  validateGridAuthorizationFields,
  type GridAuthorizationDraft,
  type GridAuthorizationFields,
} from "../../../shared/space-grid-authorization";
import type { FeasibilityApplicantType } from "../../../shared/space-feasibility";
import { feasibilityDatabase, findRequestByToken } from "./service";
import {
  buildGridAuthorizationDefaults,
  generateGridAuthorizationPdf,
} from "./grid-authorization-pdf";

/** Token-scoped read only. No signature, consent, outbox or document row is modified. */
async function authorizationContext(token: string) {
  const db = await feasibilityDatabase();
  const request = await findRequestByToken(db, token);
  if (!request.applicantType) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Selecciona el tipo de solicitante antes de preparar la autorización." });
  }
  const [submission] = await db.select({
    code: spaceSubmissions.code,
    letterSignerName: spaceSubmissions.letterSignerName,
    letterSignerDocument: spaceSubmissions.letterSignerDocument,
    submitterName: spaceSubmissions.submitterName,
    submitterDocument: spaceSubmissions.submitterDocument,
    submitterCompany: spaceSubmissions.submitterCompany,
    city: spaceSubmissions.city,
    department: spaceSubmissions.department,
    address: spaceSubmissions.address,
  }).from(spaceSubmissions).where(eq(spaceSubmissions.id, request.submissionId)).limit(1);
  if (!submission) throw new TRPCError({ code: "NOT_FOUND", message: "Espacio no encontrado." });
  return { request, submission };
}

export async function getAuthorizationDraft(token: string): Promise<GridAuthorizationDraft> {
  const { request, submission } = await authorizationContext(token);
  return { applicantType: request.applicantType!, fields: buildGridAuthorizationDefaults(submission) };
}

export async function downloadAuthorizationTemplate(input: {
  token: string;
  applicantType: FeasibilityApplicantType;
  fields: GridAuthorizationFields;
  confirmed: true;
}) {
  const { request, submission } = await authorizationContext(input.token);
  if (input.confirmed !== true) throw new TRPCError({ code: "BAD_REQUEST", message: "Revisa y confirma los datos de la autorización." });
  if (input.applicantType !== request.applicantType) {
    throw new TRPCError({ code: "CONFLICT", message: "El tipo de solicitante cambió. Actualiza el portal y vuelve a preparar la autorización." });
  }
  let fields: GridAuthorizationFields;
  try {
    fields = validateGridAuthorizationFields(input.fields, request.applicantType!);
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Completa los datos del propietario, del predio y del operador de red; para persona jurídica incluye la razón social y el NIT." });
  }
  return generateGridAuthorizationPdf({ fields, applicantType: request.applicantType!, code: submission.code, issuedAt: new Date() });
}
