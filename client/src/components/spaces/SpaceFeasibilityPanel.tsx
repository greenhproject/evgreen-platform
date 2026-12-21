import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import {
  FEASIBILITY_ALLOWED_MIME_TYPES,
  FEASIBILITY_DOCUMENT_LABELS,
  FEASIBILITY_MAX_FILE_BYTES,
  requiredFeasibilityDocuments,
  type FeasibilityDocumentType,
  type FeasibilityPortalData,
  type FeasibilityPortalDocument,
} from "@shared/space-feasibility";

/** A replacement never makes an older, approved version the current document. */
export function currentFeasibilityDocuments(
  documents: FeasibilityPortalDocument[]
) {
  const current: Partial<
    Record<FeasibilityDocumentType, FeasibilityPortalDocument>
  > = {};
  for (const document of documents) {
    const previous = current[document.documentType];
    if (
      !previous ||
      document.version > previous.version ||
      (document.version === previous.version && document.id > previous.id)
    ) {
      current[document.documentType] = document;
    }
  }
  return current;
}

export function feasibilityDocumentProgress(portal: FeasibilityPortalData) {
  const required = portal.applicantType
    ? requiredFeasibilityDocuments(portal.applicantType, portal.requirementsVersion ?? 1)
    : [];
  const current = currentFeasibilityDocuments(portal.documents);
  const received = required.filter(type => Boolean(current[type])).length;
  const approved = required.filter(
    type => current[type]?.reviewStatus === "APROBADO"
  ).length;
  const ready = required.filter(
    type =>
      current[type] &&
      current[type]?.reviewStatus !== "RECHAZADO" &&
      !portal.missingDocuments.includes(type)
  ).length;
  return {
    required,
    current,
    received,
    approved,
    ready,
    complete: required.length > 0 && ready === required.length,
  };
}

export function formatFeasibilityDate(value: string | null | undefined) {
  if (!value) return "Sin fecha disponible";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Sin fecha disponible"
    : date.toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
}

export function FeasibilityDocumentStatus({
  status,
}: {
  status: FeasibilityPortalDocument["reviewStatus"] | undefined;
}) {
  const appearance =
    status === "APROBADO"
      ? {
          text: "Documento aprobado",
          className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
          Icon: CheckCircle2,
        }
      : status === "RECHAZADO"
        ? {
            text: "Requiere corrección",
            className: "border-red-400/30 bg-red-400/10 text-red-200",
            Icon: XCircle,
          }
        : status === "RECIBIDO"
          ? {
              text: "Recibido · pendiente de revisión",
              className: "border-sky-400/30 bg-sky-400/10 text-sky-200",
              Icon: FileText,
            }
          : {
              text: "Por cargar",
              className: "border-[#374151] bg-[#0a0f1a] text-gray-300",
              Icon: FileText,
            };
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${appearance.className}`}
    >
      <appearance.Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span>{appearance.text}</span>
    </span>
  );
}

/** Only download bytes returned by the authorized RPC, never a storage URL. */
export function prepareFeasibilityDownload() {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const safari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  const viewer = ios || safari ? window.open("about:blank", "_blank") : null;
  if ((ios || safari) && !viewer)
    throw new Error("No se pudo abrir el documento.");
  if (viewer) {
    viewer.opener = null;
    viewer.document.title = "Documento de factibilidad";
    viewer.document.body.textContent = "Preparando el documento…";
  }
  return {
    opensViewer: Boolean(viewer),
    save(result: { base64: string; fileName: string; mimeType: string }) {
      if (
        !FEASIBILITY_ALLOWED_MIME_TYPES.some(
          type => type === result.mimeType
        ) ||
        !result.base64 ||
        result.base64.length > Math.ceil(FEASIBILITY_MAX_FILE_BYTES / 3) * 4
      ) {
        throw new Error("Formato de documento no permitido.");
      }
      const bytes = Uint8Array.from(window.atob(result.base64), character =>
        character.charCodeAt(0)
      );
      const signatureValid =
        result.mimeType === "application/pdf"
          ? String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-"
          : result.mimeType === "image/jpeg"
            ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
            : [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
                (byte, index) => bytes[index] === byte
              );
      if (!signatureValid || bytes.length > FEASIBILITY_MAX_FILE_BYTES)
        throw new Error("No se recibió un documento válido.");
      const blob = new Blob([bytes], { type: result.mimeType });
      const url = URL.createObjectURL(blob);
      try {
        if (viewer) {
          if (viewer.closed)
            throw new Error("La pestaña del documento se cerró.");
          viewer.location.replace(url);
        } else {
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download =
            result.fileName.replace(/[\\/\u0000-\u001f\u007f]/g, "_") ||
            "documento";
          anchor.rel = "noopener noreferrer";
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
        }
      } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
      }
      // Ordinary browser resource cleanup; allow Safari time to load the blob.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    cancel() {
      if (viewer && !viewer.closed) viewer.close();
    },
  };
}

const requestLabels: Record<FeasibilityPortalData["status"], string> = {
  PENDIENTE: "Pendiente de documentos",
  EN_REVISION: "En revisión documental",
  COMPLETO: "Revisión documental completa",
};
const emailLabels: Record<
  NonNullable<FeasibilityPortalData["emailStatus"]>,
  string
> = {
  PENDIENTE: "Pendiente de envío",
  ENVIANDO: "Enviando al proveedor",
  ENVIADO: "Enviado al proveedor",
  FALLIDO: "Envío fallido",
};
const actionClass =
  "h-auto min-h-11 whitespace-normal px-3 py-2 focus-visible:ring-emerald-400/70";

export function validFeasibilityInvitationLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !["app.evgreen.lat", "evgreen.lat", "www.evgreen.lat"].includes(
        url.hostname
      ) ||
      (url.port && url.port !== "443") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/factibilidad\/[A-Za-z0-9_-]+$/.test(url.pathname)
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

type SpaceFeasibilityPanelProps = { submissionId: number };

/** Embedded in the existing space detail; permissions remain enforced by the backend. */
export function SpaceFeasibilityPanel({
  submissionId,
}: SpaceFeasibilityPanelProps) {
  const utils = trpc.useUtils();
  const request = trpc.spaceFeasibility.getRequest.useQuery(
    { submissionId },
    { enabled: submissionId > 0, retry: false }
  );
  const invitation = trpc.spaceFeasibility.resendInvitation.useMutation();
  const download = trpc.spaceFeasibility.downloadDocument.useMutation();
  const review = trpc.spaceFeasibility.reviewDocument.useMutation();
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [invitationLink, setInvitationLink] = useState<{
    submissionId: number;
    url: string;
  } | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const actionLock = useRef(false);
  const portal: FeasibilityPortalData | null | undefined = request.data;

  useEffect(() => {
    setInvitationLink(null);
    setCopyStatus(null);
    setActionError(null);
    setNotes({});
  }, [submissionId]);

  async function refreshRequest() {
    await utils.spaceFeasibility.getRequest.invalidate({ submissionId });
  }

  async function sendInvitation() {
    if (
      actionLock.current ||
      submissionId <= 0 ||
      portal?.emailStatus === "ENVIANDO"
    )
      return;
    actionLock.current = true;
    setBusy("invitation");
    setActionError(null);
    setCopyStatus(null);
    try {
      const result = await invitation.mutateAsync({ submissionId });
      const url = validFeasibilityInvitationLink(result.portal);
      setInvitationLink(url ? { submissionId, url } : null);
      let refreshed = true;
      try {
        await refreshRequest();
      } catch {
        refreshed = false;
      }
      if (!result.success) {
        setActionError(
          `La solicitud y su enlace se conservaron, pero el proveedor no confirmó el envío del correo. ${url ? "Puedes copiar el enlace personal y enviarlo directamente al solicitante por un canal privado." : "Vuelve a intentar el envío."}${refreshed ? "" : " No se pudo actualizar el expediente; pulsa Actualizar para consultar el estado."}`
        );
      } else {
        toast.success(
          "Solicitud procesada. Revisa el estado del correo; no se confirma la entrega."
        );
        if (!refreshed)
          setActionError(
            "La solicitud fue procesada, pero no se pudo actualizar el expediente. Pulsa Actualizar para consultar el estado del correo."
          );
      }
    } catch {
      try {
        await refreshRequest();
      } catch {
        /* Keep the last known state with a retry. */
      }
      setActionError(
        "No fue posible procesar el envío. Consulta el estado y vuelve a intentarlo; no se confirma la entrega del correo."
      );
    } finally {
      actionLock.current = false;
      setBusy(null);
    }
  }

  async function copyInvitationLink() {
    if (actionLock.current || invitationLink?.submissionId !== submissionId)
      return;
    actionLock.current = true;
    setBusy("copy-link");
    setCopyStatus(null);
    try {
      let copied = false;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(invitationLink.url);
          copied = true;
        } catch {
          /* Try the user-click fallback below. */
        }
      }
      if (!copied) {
        const focused = document.activeElement;
        const textarea = document.createElement("textarea");
        textarea.value = invitationLink.url;
        textarea.setAttribute("aria-hidden", "true");
        textarea.style.cssText =
          "position:fixed;left:-9999px;top:0;opacity:0;font-size:16px;";
        document.body.appendChild(textarea);
        try {
          textarea.focus();
          textarea.select();
          copied = document.execCommand("copy");
        } finally {
          textarea.remove();
          if (focused instanceof HTMLElement) focused.focus();
        }
      }
      if (!copied) throw new Error("Copiado no disponible");
      setCopyStatus(
        "Enlace personal copiado. Compártelo únicamente con el solicitante por un canal privado."
      );
    } catch {
      setCopyStatus(
        "No se pudo copiar el enlace. Permite el acceso al portapapeles y vuelve a intentarlo."
      );
    } finally {
      actionLock.current = false;
      setBusy(null);
    }
  }

  async function downloadDocument(documentId: number) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(`download-${documentId}`);
    setActionError(null);
    let prepared: ReturnType<typeof prepareFeasibilityDownload> | undefined;
    try {
      prepared = prepareFeasibilityDownload();
      const result = await download.mutateAsync({ documentId });
      prepared.save(result);
      toast.success(
        prepared.opensViewer
          ? "Documento abierto. Usa Compartir o Guardar para conservarlo."
          : "Descarga preparada."
      );
    } catch {
      prepared?.cancel();
      setActionError(
        "No fue posible descargar el documento. Vuelve a intentarlo; si usas Safari, permite abrir una pestaña."
      );
    } finally {
      actionLock.current = false;
      setBusy(null);
    }
  }

  async function reviewDocument(
    documentId: number,
    status: "APROBADO" | "RECHAZADO"
  ) {
    if (actionLock.current) return;
    const note = notes[documentId]?.trim() || "";
    if (status === "RECHAZADO" && !note) {
      setActionError(
        "Escribe una observación para explicar qué debe corregir el solicitante."
      );
      return;
    }
    actionLock.current = true;
    setBusy(`review-${documentId}`);
    setActionError(null);
    try {
      await review.mutateAsync({
        documentId,
        status,
        ...(note ? { note } : {}),
      });
      await refreshRequest();
      setNotes(previous => ({ ...previous, [documentId]: "" }));
      toast.success(
        status === "APROBADO"
          ? "Documento aprobado. Esto no confirma la viabilidad del proyecto."
          : "Corrección registrada."
      );
    } catch {
      setActionError(
        "No fue posible guardar la revisión. Actualiza la solicitud y vuelve a intentarlo."
      );
    } finally {
      actionLock.current = false;
      setBusy(null);
    }
  }

  const progress = portal ? feasibilityDocumentProgress(portal) : null;
  const expired = Boolean(
    portal && new Date(portal.expiresAt).getTime() <= Date.now()
  );
  const currentIds = new Set(
    progress?.required.map(type => progress.current[type]?.id)
  );
  const history =
    portal?.documents
      .filter(document => !currentIds.has(document.id))
      .sort((a, b) => b.id - a.id) || [];
  const locked =
    busy !== null ||
    invitation.isPending ||
    download.isPending ||
    review.isPending;

  return (
    <section
      aria-labelledby={`feasibility-panel-${submissionId}`}
      className="w-full min-w-0 rounded-2xl border border-[#1f2937] bg-[#111827] p-4 text-gray-100 sm:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-emerald-300">
            <ShieldCheck aria-hidden="true" className="h-5 w-5" />
            <span className="text-xs font-medium uppercase tracking-wider">
              Factibilidad
            </span>
          </div>
          <h3
            id={`feasibility-panel-${submissionId}`}
            className="text-lg font-semibold text-white"
          >
            Documentación del espacio
          </h3>
          <p className="mt-1 max-w-2xl text-sm text-gray-400">
            Revisión previa al estudio técnico. Recibir o aprobar un documento
            no aprueba la instalación ni la inversión.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className={`${actionClass} w-full border-[#374151] text-gray-200 hover:bg-[#1f2937] hover:text-white sm:w-auto`}
          disabled={locked || request.isFetching || submissionId <= 0}
          onClick={() => void request.refetch()}
          aria-label="Actualizar solicitud de factibilidad"
        >
          {request.isFetching ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <RefreshCw aria-hidden="true" />
          )}
          Actualizar
        </Button>
      </div>

      {submissionId <= 0 ? (
        <p role="alert" className="mt-4 text-sm text-amber-200">
          No hay una postulación válida para consultar.
        </p>
      ) : request.isLoading ? (
        <div
          role="status"
          className="mt-5 flex items-center gap-2 rounded-xl bg-[#0a0f1a] p-4 text-sm text-gray-300"
        >
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          Cargando solicitud de documentos…
        </div>
      ) : request.isError && !portal ? (
        <div
          role="alert"
          className="mt-5 rounded-xl border border-red-400/20 bg-red-400/5 p-4 text-sm text-red-200"
        >
          No fue posible consultar la solicitud. Utiliza Actualizar para
          reintentar.
        </div>
      ) : !portal ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#374151] bg-[#0a0f1a] p-5">
          <h4 className="font-medium text-white">Solicitud no creada</h4>
          <p className="mt-2 text-sm text-gray-400">
            Para un espacio con carta firmada, puedes crear la solicitud y
            enviar la invitación a cargar documentos. No se enviará ningún
            correo hasta que pulses el botón.
          </p>
          <Button
            type="button"
            onClick={() => void sendInvitation()}
            disabled={locked}
            aria-busy={busy === "invitation"}
            className={`${actionClass} mt-4 w-full bg-emerald-600 text-white hover:bg-emerald-700 sm:w-auto`}
          >
            {busy === "invitation" ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <Mail aria-hidden="true" />
            )}
            {busy === "invitation"
              ? "Procesando solicitud…"
              : "Enviar solicitud de documentos"}
          </Button>
        </div>
      ) : progress ? (
        <div className="mt-5 space-y-5">
          {request.isError && (
            <p role="alert" className="text-sm text-amber-200">
              No se pudo actualizar. Se muestra la última información
              disponible; pulsa Actualizar para reintentar.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#1f2937] bg-[#0a0f1a] p-4">
              <p className="text-xs text-gray-400">Estado de la solicitud</p>
              <p className="mt-1 font-medium text-emerald-200">
                {requestLabels[portal.status]}
              </p>
              <p className="mt-2 text-sm text-gray-300">
                {portal.applicantType
                  ? `${progress.received} de ${progress.required.length} documentos recibidos · ${progress.approved} aprobados`
                  : "Tipo de solicitante pendiente de selección"}
              </p>
              <p className="mt-2 text-xs text-gray-400">
                {portal.applicantType === "NATURAL"
                  ? "Persona natural"
                  : portal.applicantType === "JURIDICA"
                    ? "Persona jurídica"
                    : "Sin tipo definido"}
              </p>
              <p
                className={`mt-1 text-xs ${expired ? "text-amber-200" : "text-gray-400"}`}
              >
                {expired ? "Enlace expirado" : "Vigencia del enlace"}:{" "}
                {formatFeasibilityDate(portal.expiresAt)}
              </p>
            </div>
            <div className="rounded-xl border border-[#1f2937] bg-[#0a0f1a] p-4">
              <p className="text-xs text-gray-400">Invitación por correo</p>
              <p
                className={`mt-1 font-medium ${portal.emailStatus === "FALLIDO" ? "text-red-200" : "text-gray-200"}`}
              >
                {portal.emailStatus
                  ? emailLabels[portal.emailStatus]
                  : "Sin estado disponible"}
              </p>
              <p className="mt-1 text-xs text-gray-400">
                El envío al proveedor no confirma la entrega al destinatario.
              </p>
              {portal.emailSentAt && (
                <p className="mt-2 text-xs text-gray-400">
                  Enviado al proveedor:{" "}
                  {formatFeasibilityDate(portal.emailSentAt)}
                </p>
              )}
              {portal.emailAttempts !== undefined && (
                <p className="mt-1 text-xs text-gray-400">
                  Intentos registrados: {portal.emailAttempts}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => void sendInvitation()}
                disabled={locked || portal.emailStatus === "ENVIANDO"}
                aria-busy={busy === "invitation"}
                className={`${actionClass} mt-3 w-full border-[#374151] text-gray-200 hover:bg-[#1f2937] hover:text-white`}
              >
                {busy === "invitation" ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Mail aria-hidden="true" />
                )}
                {busy === "invitation"
                  ? "Procesando envío…"
                  : "Reenviar solicitud de documentos"}
              </Button>
            </div>
          </div>

          {!portal.applicantType && (
            <p
              role="status"
              className="rounded-xl bg-[#0a0f1a] p-4 text-sm text-gray-300"
            >
              El solicitante debe elegir persona natural o jurídica en el portal
              para definir los documentos requeridos.
            </p>
          )}
          <div className="space-y-3">
            {progress.required.map(type => {
              const document = progress.current[type];
              return (
                <article
                  key={type}
                  className="min-w-0 rounded-xl border border-[#1f2937] bg-[#0a0f1a] p-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <h4 className="min-w-0 text-sm font-medium text-white">
                      {FEASIBILITY_DOCUMENT_LABELS[type]}
                    </h4>
                    <FeasibilityDocumentStatus
                      status={document?.reviewStatus}
                    />
                  </div>
                  {!document ? (
                    <p className="mt-3 text-sm text-gray-400">
                      El solicitante todavía no ha cargado este documento.
                    </p>
                  ) : (
                    <>
                      <p className="mt-3 break-words text-sm text-gray-200 [overflow-wrap:anywhere]">
                        {document.fileName}
                      </p>
                      <p className="mt-1 text-xs text-gray-400">
                        Versión {document.version} ·{" "}
                        {formatFeasibilityDate(document.uploadedAt)}
                      </p>
                      {document.reviewNote && (
                        <p className="mt-3 whitespace-pre-wrap break-words rounded-lg border border-[#374151] p-3 text-sm text-gray-300 [overflow-wrap:anywhere]">
                          <span className="font-medium">
                            Observación registrada:{" "}
                          </span>
                          {document.reviewNote}
                        </p>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void downloadDocument(document.id)}
                        disabled={locked}
                        aria-label={`Descargar ${FEASIBILITY_DOCUMENT_LABELS[type]}, versión ${document.version}`}
                        className={`${actionClass} mt-3 w-full border-[#374151] text-gray-200 hover:bg-[#1f2937] hover:text-white sm:w-auto`}
                      >
                        {busy === `download-${document.id}` ? (
                          <Loader2
                            aria-hidden="true"
                            className="animate-spin"
                          />
                        ) : (
                          <Download aria-hidden="true" />
                        )}
                        Descargar documento
                      </Button>
                      <label
                        htmlFor={`review-note-${submissionId}-${document.id}`}
                        className="mt-4 block text-xs font-medium text-gray-300"
                      >
                        Observación de revisión (obligatoria para rechazar)
                      </label>
                      <Textarea
                        id={`review-note-${submissionId}-${document.id}`}
                        value={notes[document.id] || ""}
                        onChange={event =>
                          setNotes(previous => ({
                            ...previous,
                            [document.id]: event.target.value,
                          }))
                        }
                        disabled={locked}
                        maxLength={2000}
                        placeholder="Indica qué debe corregir el solicitante…"
                        className="mt-2 min-h-24 border-[#374151] bg-[#111827] text-gray-100 placeholder:text-gray-500 focus-visible:ring-emerald-400/60"
                      />
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <Button
                          type="button"
                          disabled={
                            locked || document.reviewStatus === "APROBADO"
                          }
                          onClick={() =>
                            void reviewDocument(document.id, "APROBADO")
                          }
                          aria-label={`Aprobar ${FEASIBILITY_DOCUMENT_LABELS[type]}`}
                          className={`${actionClass} bg-emerald-600 text-white hover:bg-emerald-700`}
                        >
                          {busy === `review-${document.id}` ? (
                            <Loader2
                              aria-hidden="true"
                              className="animate-spin"
                            />
                          ) : (
                            <CheckCircle2 aria-hidden="true" />
                          )}
                          Aprobar documento
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={locked || !notes[document.id]?.trim()}
                          onClick={() =>
                            void reviewDocument(document.id, "RECHAZADO")
                          }
                          aria-label={`Rechazar ${FEASIBILITY_DOCUMENT_LABELS[type]} y solicitar corrección`}
                          className={`${actionClass} border-red-400/30 text-red-200 hover:bg-red-400/10 hover:text-red-100`}
                        >
                          <XCircle aria-hidden="true" />
                          Rechazar y solicitar corrección
                        </Button>
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>

          {history.length > 0 && (
            <details className="rounded-xl border border-[#1f2937] bg-[#0a0f1a] p-4">
              <summary className="cursor-pointer text-sm font-medium text-gray-200 focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
                Historial y documentos de otro tipo de solicitante (
                {history.length})
              </summary>
              <p className="mt-2 text-xs text-gray-400">
                Las versiones anteriores se conservan; no cuentan como
                documentos actuales para completar la solicitud.
              </p>
              <ul className="mt-3 space-y-3">
                {history.map(document => (
                  <li
                    key={document.id}
                    className="border-t border-[#1f2937] pt-3"
                  >
                    <p className="text-sm text-white">
                      {FEASIBILITY_DOCUMENT_LABELS[document.documentType]}
                    </p>
                    <p className="mt-1 break-words text-sm text-gray-300 [overflow-wrap:anywhere]">
                      {document.fileName}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Versión {document.version} ·{" "}
                      {formatFeasibilityDate(document.uploadedAt)}
                    </p>
                    <div className="mt-2">
                      <FeasibilityDocumentStatus
                        status={document.reviewStatus}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={locked}
                      onClick={() => void downloadDocument(document.id)}
                      aria-label={`Descargar versión ${document.version} de ${FEASIBILITY_DOCUMENT_LABELS[document.documentType]}`}
                      className={`${actionClass} mt-2 w-full border-[#374151] text-gray-200 hover:bg-[#1f2937] hover:text-white sm:w-auto`}
                    >
                      {busy === `download-${document.id}` ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                      ) : (
                        <Download aria-hidden="true" />
                      )}
                      Descargar versión {document.version}
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : null}
      {invitationLink?.submissionId === submissionId && (
        <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/5 p-4">
          <h4 className="text-sm font-medium text-amber-100">
            Alternativa de envío privado
          </h4>
          <p className="mt-2 text-xs leading-relaxed text-gray-300">
            Este enlace personal permite acceder a los documentos. No lo
            publiques ni lo compartas con terceros; úsalo sólo para ayudar al
            solicitante.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void copyInvitationLink()}
            disabled={locked}
            aria-busy={busy === "copy-link"}
            className={`${actionClass} mt-3 w-full border-amber-400/30 text-amber-100 hover:bg-amber-400/10 hover:text-amber-100 sm:w-auto`}
          >
            {busy === "copy-link" ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <Copy aria-hidden="true" />
            )}
            Copiar enlace personal
          </Button>
          {copyStatus && (
            <p role="status" className="mt-3 text-xs text-gray-200">
              {copyStatus}
            </p>
          )}
        </div>
      )}
      {actionError && (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-200"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          {actionError}
        </p>
      )}
    </section>
  );
}

export default SpaceFeasibilityPanel;
