import {
  FEASIBILITY_DOCUMENT_LABELS,
  FEASIBILITY_REQUIREMENTS_VERSION,
  requiredFeasibilityDocuments,
} from "../../../shared/space-feasibility";
import { buildEmailParams } from "../../utils/email-helper";

export const FEASIBILITY_EMAIL_FROM =
  process.env.SPACE_FEASIBILITY_EMAIL_FROM ||
  "EVGreen <notificaciones@evgreen.lat>";
export const FEASIBILITY_EMAIL_COPY = "admin@greenhproject.com";
export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    c =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!
  );
}
export function canonicalApplicationBase(): string {
  // No request host, credentials, path, query or arbitrary host can influence the link.
  for (const value of [
    process.env.PUBLIC_APP_URL,
    process.env.VITE_API_URL,
    process.env.APP_URL,
  ]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      if (
        url.protocol === "https:" &&
        ["app.evgreen.lat", "evgreen.lat", "www.evgreen.lat"].includes(
          url.hostname
        ) &&
        !url.username &&
        !url.password &&
        (!url.port || url.port === "443")
      )
        return url.origin;
    } catch {
      /* fall through to the approved default */
    }
  }
  return "https://app.evgreen.lat";
}
export function portalUrl(token: string): string {
  return `${canonicalApplicationBase()}/factibilidad/${token}`;
}
export function buildInvitationPayload(
  submission: { submitterEmail: string; spaceName: string; code: string },
  token: string,
  generation: number,
  url = portalUrl(token),
  requirementsVersion = FEASIBILITY_REQUIREMENTS_VERSION
) {
  const natural = requiredFeasibilityDocuments("NATURAL", requirementsVersion).map(
    type => FEASIBILITY_DOCUMENT_LABELS[type]
  );
  const legal = requiredFeasibilityDocuments("JURIDICA", requirementsVersion).map(
    type => FEASIBILITY_DOCUMENT_LABELS[type]
  );
  const list = (items: string[]) =>
    `<ul style="padding-left:22px;line-height:1.8">${items.map(label => `<li>${escapeHtml(label)}</li>`).join("")}</ul>`;
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f6f5;font-family:Arial,sans-serif;color:#183c32"><table role="presentation" style="width:100%;padding:32px 16px"><tr><td><div style="max-width:620px;margin:auto;background:#fff;border:1px solid #dce6e1;border-radius:16px;overflow:hidden"><div style="padding:28px 32px;background:#073f32;color:#fff;font-size:24px;font-weight:bold">EVGreen</div><div style="padding:32px"><h1 style="font-size:26px;line-height:1.2">Gracias por tu firma</h1><p>Recibimos la firma de tu carta de intención para <strong>${escapeHtml(submission.spaceName)}</strong> (${escapeHtml(submission.code)}). El siguiente paso es compartir los documentos para estudiar la factibilidad de la estación.</p><p>En el portal podrás seleccionar si realizas la solicitud como persona natural o jurídica, cargar tus archivos de forma protegida y consultar su revisión.</p>${requirementsVersion >= 2 ? "<p><strong>Autorización ante el operador de red:</strong> en el portal podrás revisar los datos precargados, completar la información del propietario y del predio y descargar el formato con fecha actual de Colombia. Debe firmarlo quien autoriza y cargarlo en el portal. No reutilizamos la firma de la carta de intención.</p>" : ""}<p style="margin:28px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#087951;color:#fff;text-decoration:none;padding:15px 22px;border-radius:8px;font-weight:bold">Completar documentos de factibilidad</a></p><h2 style="font-size:18px">Persona natural: ${natural.length} documentos</h2>${list(natural)}<h2 style="font-size:18px">Persona jurídica: ${legal.length} documentos</h2>${list(legal)}<p>Formatos PDF, JPEG o PNG; máximo 10 MB por archivo. El enlace es personal y tiene vigencia de 90 días. No lo compartas ni envíes documentos de identidad por correo.</p><p>La documentación será utilizada exclusivamente para su revisión y el estudio de factibilidad. Cargar los documentos no implica aprobación técnica ni autorización de instalación.</p><p>Si necesitas ayuda, responde a este correo. Nuestro equipo te acompañará en el proceso.</p><p style="font-size:12px;color:#5a7068;word-break:break-all">Si el botón no funciona, abre este enlace:<br>${escapeHtml(url)}</p></div><div style="padding:20px 32px;background:#eef4f1;font-size:12px">EVGreen · Green House Project S.A.S.</div></div></td></tr></table></body></html>`;
  const payload = buildEmailParams({
    from: FEASIBILITY_EMAIL_FROM,
    to: submission.submitterEmail,
    subject: "Gracias por tu firma: completemos los documentos de factibilidad",
    html,
    replyTo: FEASIBILITY_EMAIL_COPY,
    headers: {
      "X-Entity-Ref-ID": `evgreen-feasibility-${submission.code}-${generation}`,
    },
  });
  return {
    ...payload,
    ...(submission.submitterEmail.toLowerCase() === FEASIBILITY_EMAIL_COPY
      ? {}
      : { bcc: FEASIBILITY_EMAIL_COPY }),
  };
}
export type InvitationPayload = ReturnType<typeof buildInvitationPayload>;
