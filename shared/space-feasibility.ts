export const FEASIBILITY_APPLICANT_TYPES = ["NATURAL", "JURIDICA"] as const;
export type FeasibilityApplicantType = typeof FEASIBILITY_APPLICANT_TYPES[number];
export const FEASIBILITY_REQUIREMENTS_VERSION = 2;
export const FEASIBILITY_DOCUMENT_TYPES = ["IDENTIDAD_NATURAL", "CAMARA_COMERCIO", "IDENTIDAD_REPRESENTANTE", "TRADICION_LIBERTAD", "RECIBO_ENERGIA", "AUTORIZACION_OPERADOR_RED"] as const;
export type FeasibilityDocumentType = typeof FEASIBILITY_DOCUMENT_TYPES[number];
export const FEASIBILITY_DOCUMENT_LABELS: Record<FeasibilityDocumentType, string> = {
  IDENTIDAD_NATURAL: "Cédula de ciudadanía del solicitante",
  CAMARA_COMERCIO: "Certificado de Cámara de Comercio",
  IDENTIDAD_REPRESENTANTE: "Cédula del representante legal",
  TRADICION_LIBERTAD: "Certificado de tradición y libertad del predio",
  RECIBO_ENERGIA: "Recibo de energía actualizado",
  AUTORIZACION_OPERADOR_RED: "Autorización firmada para trámites ante el operador de red",
};
export const FEASIBILITY_DOCUMENT_HELP: Record<FeasibilityDocumentType, string> = {
  IDENTIDAD_NATURAL: "Adjunta ambas caras en un solo PDF o una imagen legible.",
  CAMARA_COMERCIO: "Certificado reciente de existencia y representación legal de la empresa.",
  IDENTIDAD_REPRESENTANTE: "Documento legible del representante legal, preferiblemente ambas caras en un PDF.",
  TRADICION_LIBERTAD: "Certificado correspondiente al predio donde se propone instalar la estación.",
  RECIBO_ENERGIA: "Última factura disponible, con dirección, número de cuenta y datos del servicio legibles.",
  AUTORIZACION_OPERADOR_RED: "Prepara el formato con los datos del propietario y del predio, descárgalo, fírmalo y carga aquí el documento firmado. Descargar el formato no constituye una firma ni reemplaza la revisión documental.",
};
/** Version 1 is retained for existing requests; new requests explicitly store version 2. */
export function requiredFeasibilityDocuments(type: FeasibilityApplicantType, requirementsVersion = FEASIBILITY_REQUIREMENTS_VERSION): FeasibilityDocumentType[] {
  return [...(type === "NATURAL" ? ["IDENTIDAD_NATURAL" as const] : ["CAMARA_COMERCIO" as const, "IDENTIDAD_REPRESENTANTE" as const]), "TRADICION_LIBERTAD", "RECIBO_ENERGIA", ...(requirementsVersion >= 2 ? ["AUTORIZACION_OPERADOR_RED" as const] : [])];
}
export const FEASIBILITY_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const FEASIBILITY_ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export const FEASIBILITY_PRIVACY_TEXT = "Autorizo a Green House Project S.A.S., a través de EVGreen, a tratar los documentos que adjunto exclusivamente para revisar la documentación y realizar el estudio de factibilidad de la estación propuesta. Confirmo que tengo autorización para suministrarlos. La entrega de documentos no implica aprobación de viabilidad ni autorización de instalación.";
export type FeasibilityPortalDocument = {
  id: number; documentType: FeasibilityDocumentType; fileName: string; mimeType: string;
  fileSize: number; version: number; reviewStatus: "RECIBIDO" | "APROBADO" | "RECHAZADO";
  reviewNote: string | null; uploadedAt: string;
};
export type FeasibilityPortalData = {
  submissionId: number; spaceName: string; code: string; city: string;
  /** Missing only in old cached clients / historical test fixtures: treat as version 1. */
  requirementsVersion?: number;
  applicantType: FeasibilityApplicantType | null;
  status: "PENDIENTE" | "EN_REVISION" | "COMPLETO";
  expiresAt: string; documents: FeasibilityPortalDocument[];
  missingDocuments: FeasibilityDocumentType[];
  emailStatus?: "PENDIENTE" | "ENVIANDO" | "ENVIADO" | "FALLIDO";
  emailSentAt?: string | null; emailAttempts?: number;
};
