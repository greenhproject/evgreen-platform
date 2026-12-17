/** Texto de la carta: compartido por la pantalla de aceptación y su PDF completo.
 * Las descargas históricas sin original usan space-letter-content-legacy.ts.
 */
export const SPACE_LETTER_VERSION = "2026-12-17.1";
export const SPACE_LETTER_TITLE = "Carta de intención y autorización de estudios técnicos";
export const SPACE_LETTER_ISSUER = {
  name: "Green House Project",
  nit: "901.447.678-0",
  businessLine: "EVGreen",
} as const;
export const SPACE_LETTER_INTRO = "Por medio de la presente, manifiesto mi interés y voluntad de participar como Aliado Comercial en la red de infraestructura de carga para vehículos eléctricos de EVGreen, una marca y línea de negocio de Green House Project (NIT 901.447.678-0).";
export const SPACE_LETTER_DECLARATION = "Declaro que soy el propietario, representante legal o persona autorizada para disponer del espacio postulado, y que:";
export const SPACE_LETTER_WITHDRAWAL_AMOUNT_COP = 1_000_000;
export const SPACE_LETTER_WITHDRAWAL_TITLE = "Condición de desistimiento";
export const SPACE_LETTER_WITHDRAWAL_CLAUSE = "Si desisto de continuar con el proceso de evaluación del espacio después de firmar esta carta y de que EVGreen haya iniciado estudios técnicos o trámites para evaluar su viabilidad, deberé pagar a Green House Project, a través de su línea EVGreen, un valor único de $1.000.000 COP (un millón de pesos colombianos) por concepto de desistimiento. Este cobro requiere constancia del inicio de los estudios o trámites; no se genera por el envío de la carta ni por la sola firma sin dicho inicio.";
export const SPACE_LETTER_ALLY_TERMS = [
  "Autorizo a EVGreen a realizar los estudios técnicos necesarios para evaluar la viabilidad de instalación de cargadores de vehículos eléctricos en mi espacio.",
  "Autorizo la publicación de la información del espacio en la plataforma de inversión de EVGreen para atraer capital que financie la instalación.",
  "Me comprometo a facilitar el acceso al espacio para las visitas técnicas y la eventual instalación de los equipos.",
  "Entiendo que esta carta expresa una intención preliminar y no obliga a celebrar el contrato definitivo ni garantiza la instalación o financiación. La condición de desistimiento expresamente aceptada en esta carta se mantiene independiente del contrato definitivo.",
  SPACE_LETTER_WITHDRAWAL_CLAUSE,
] as const;
export const SPACE_LETTER_EVGREEN_TERMS = [
  "Realizar la inversión necesaria para la instalación de los cargadores sin costo para el aliado comercial.",
  "Encargarse de la operación, mantenimiento y soporte técnico de los equipos.",
  "Compartir un porcentaje de los ingresos generados por las cargas realizadas en el espacio, según los términos que se acuerden en el contrato definitivo.",
] as const;
export const SPACE_LETTER_LEGAL_NOTE = "Esta carta es un documento preliminar. Los términos definitivos de instalación y operación se establecerán en un contrato formal antes de cualquier instalación, sin perjuicio de la condición de desistimiento aquí aceptada. La firma no implica que los estudios o trámites ya hayan comenzado.";
export const SPACE_LETTER_ACCEPTANCE = "He leído y acepto los términos de la carta de intención, incluida la condición de pago único de $1.000.000 COP por desistimiento únicamente después de mi firma y del inicio de estudios o trámites por EVGreen. Confirmo que tengo la autoridad para firmar este documento en representación del espacio postulado.";
export const SPACE_LETTER_RECONSTRUCTION_NOTICE = "Copia reconstruida desde el texto estándar de la carta y los datos de aceptación conservados. La identificación del emisor se actualiza al NIT 901.447.678-0. No se conserva un PDF ni una versión individual del texto original; esta copia no incorpora facultades nuevas ni modifica la aceptación registrada.";
export const SPACE_LETTER_TEXT = [
  SPACE_LETTER_TITLE,
  SPACE_LETTER_INTRO,
  SPACE_LETTER_DECLARATION,
  ...SPACE_LETTER_ALLY_TERMS,
  "EVGreen se compromete a:",
  ...SPACE_LETTER_EVGREEN_TERMS,
  SPACE_LETTER_LEGAL_NOTE,
  SPACE_LETTER_ACCEPTANCE,
].join("\n\n");
