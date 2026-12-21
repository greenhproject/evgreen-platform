import { z } from "zod";
import type { FeasibilityApplicantType } from "./space-feasibility";

/** Datos del profesional tomados de la carta aportada por el usuario. */
export const GRID_AUTHORIZATION_ENGINEER = {
  name: "WILLIAM JAVIER LEMUS VARGAS",
  document: "1.105.425.940",
  registration: "CN205-133463",
  company: "Green House Project S.A.S.",
  nit: "901.447.678-0",
  businessLine: "EVGreen",
} as const;
export const GRID_AUTHORIZATION_DEFAULT_OPERATOR = "ENEL COLOMBIA S.A. E.S.P.";
export const GRID_AUTHORIZATION_VERSION = "2026-12-21.1";
export const GRID_AUTHORIZATION_CONFIRMATION =
  "Revisé los datos y confirmo que corresponden al propietario del predio o a su representante legal. Descargar el formato no lo firma; debe ser firmado por quien autoriza y cargado en este portal.";

function field(max: number, required = true) {
  const value = z.string().regex(/^[^\u0000-\u001f\u007f]*$/, "No se permiten saltos de línea ni caracteres de control.").trim().max(max);
  return required ? value.min(1, "Completa este dato.") : value;
}
export const gridAuthorizationFieldsSchema = z.object({
  ownerName: field(255),
  ownerDocument: field(50),
  ownerDocumentType: z.enum(["C.C.", "C.E.", "Pasaporte"]),
  companyName: field(255, false),
  companyNit: field(50, false),
  city: field(100),
  department: field(100, false),
  address: field(500),
  propertyId: field(120),
  gridOperator: field(160),
}).strict();
export type GridAuthorizationFields = z.infer<typeof gridAuthorizationFieldsSchema>;
export type GridAuthorizationDraft = {
  applicantType: FeasibilityApplicantType;
  fields: GridAuthorizationFields;
};

export function validateGridAuthorizationFields(fields: unknown, applicantType: FeasibilityApplicantType): GridAuthorizationFields {
  const parsed = gridAuthorizationFieldsSchema.parse(fields);
  if (applicantType === "JURIDICA" && (!parsed.companyName || !parsed.companyNit)) {
    throw new Error("Completa la razón social y el NIT del propietario del predio.");
  }
  return parsed;
}
