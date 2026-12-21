import { useEffect, useRef, useState } from "react";
import { useRoute } from "wouter";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserRound,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import {
  FEASIBILITY_ALLOWED_MIME_TYPES,
  FEASIBILITY_DOCUMENT_HELP,
  FEASIBILITY_DOCUMENT_LABELS,
  FEASIBILITY_MAX_FILE_BYTES,
  FEASIBILITY_PRIVACY_TEXT,
  requiredFeasibilityDocuments,
  type FeasibilityApplicantType,
  type FeasibilityDocumentType,
  type FeasibilityPortalData,
} from "@shared/space-feasibility";
import {
  feasibilityDocumentProgress,
  FeasibilityDocumentStatus,
  formatFeasibilityDate,
  prepareFeasibilityDownload,
} from "@/components/spaces/SpaceFeasibilityPanel";

import { GridAuthorizationForm } from "@/components/spaces/GridAuthorizationForm";

const primaryAction =
  "h-auto min-h-12 whitespace-normal rounded-xl bg-emerald-600 px-4 py-3 text-white hover:bg-emerald-700 focus-visible:ring-emerald-400/70";
const secondaryAction =
  "h-auto min-h-11 whitespace-normal rounded-xl border-[#374151] px-4 py-2 text-gray-200 hover:bg-[#1f2937] hover:text-white focus-visible:ring-emerald-400/70";

type PortalError = "invalid" | "expired" | "unavailable";

/** Do not render RPC error messages: they may contain a bearer token or private metadata. */
function portalErrorKind(cause: unknown): PortalError {
  if (typeof cause !== "object" || cause === null) return "unavailable";
  const data = "data" in cause ? cause.data : undefined;
  const code =
    typeof data === "object" && data !== null && "code" in data
      ? data.code
      : undefined;
  const message =
    "message" in cause && typeof cause.message === "string"
      ? cause.message
      : "";
  if (/expir|vencid/i.test(message)) return "expired";
  if (
    code === "UNAUTHORIZED" ||
    code === "FORBIDDEN" ||
    code === "NOT_FOUND" ||
    code === "BAD_REQUEST"
  )
    return "invalid";
  return "unavailable";
}

export function validateFeasibilityFile(
  file: Pick<File, "size" | "type">
): string | null {
  if (file.size === 0)
    return "El archivo está vacío. Selecciona un documento legible.";
  if (file.size > FEASIBILITY_MAX_FILE_BYTES)
    return "El archivo supera los 10 MB. Reduce su tamaño y vuelve a seleccionarlo.";
  if (!FEASIBILITY_ALLOWED_MIME_TYPES.some(type => type === file.type))
    return "Formato no permitido. Selecciona un PDF, JPEG o PNG.";
  return null;
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer el archivo"));
    reader.onabort = () => reject(new Error("Lectura cancelada"));
    reader.onload = () => {
      if (typeof reader.result !== "string")
        return reject(new Error("No se pudo leer el archivo"));
      const comma = reader.result.indexOf(",");
      if (comma < 0) return reject(new Error("No se pudo leer el archivo"));
      resolve(reader.result.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

export default function SpaceFeasibility() {
  const [, params] = useRoute("/factibilidad/:token");
  const token = params?.token || "";
  const getPortal = trpc.spaceFeasibility.getPortal.useMutation();
  const setApplicant = trpc.spaceFeasibility.setApplicantType.useMutation();
  const upload = trpc.spaceFeasibility.uploadDocument.useMutation();
  const submit = trpc.spaceFeasibility.submitDocuments.useMutation();
  const download = trpc.spaceFeasibility.downloadPublicDocument.useMutation();
  const [portalState, setPortalState] = useState<{
    token: string;
    data: FeasibilityPortalData;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<PortalError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const actionLock = useRef(false);
  const activeToken = useRef(token);
  const mounted = useRef(true);
  const fileInputs = useRef<
    Partial<Record<FeasibilityDocumentType, HTMLInputElement | null>>
  >({});
  const loadPortal = getPortal.mutateAsync;
  const portal = portalState?.token === token ? portalState.data : null;

  // The policy is set before loading portal data and restored when leaving this page.
  // Global route analytics must also exclude/redact this bearer-token route in App.
  useEffect(() => {
    const metas = Array.from(
      document.head.querySelectorAll<HTMLMetaElement>('meta[name="referrer"]')
    );
    const previous = metas.map(meta => ({
      meta,
      content: meta.getAttribute("content"),
    }));
    const created = metas.length === 0 ? document.createElement("meta") : null;
    if (created) {
      created.name = "referrer";
      created.content = "no-referrer";
      document.head.appendChild(created);
    }
    metas.forEach(meta => {
      meta.content = "no-referrer";
    });
    return () => {
      created?.remove();
      previous.forEach(({ meta, content }) => {
        if (content === null) meta.removeAttribute("content");
        else meta.setAttribute("content", content);
      });
    };
  }, []);

  useEffect(() => {
    mounted.current = true;
    activeToken.current = token;
    setPrivacyConsent(false);
    setActionError(null);
    setBusy(null);
    return () => {
      mounted.current = false;
    };
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    if (!token) {
      setLoadError("invalid");
      setLoading(false);
      return;
    }
    // Mutation inputs are sent in the request body, not a token-bearing query URL.
    void loadPortal({ token })
      .then((data: FeasibilityPortalData) => {
        if (!cancelled) setPortalState({ token, data });
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setPortalState(null);
          setLoadError(portalErrorKind(cause));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, reload, loadPortal]);

  const progress = portal ? feasibilityDocumentProgress(portal) : null;
  const expired = Boolean(
    portal && new Date(portal.expiresAt).getTime() <= Date.now()
  );
  const locked =
    loading ||
    busy !== null ||
    getPortal.isPending ||
    setApplicant.isPending ||
    upload.isPending ||
    submit.isPending ||
    download.isPending;
  const alreadySubmitted =
    portal?.status === "EN_REVISION" || portal?.status === "COMPLETO";

  function isActive(requestToken: string) {
    return mounted.current && activeToken.current === requestToken;
  }
  function updatePortal(data: FeasibilityPortalData, requestToken: string) {
    if (isActive(requestToken)) setPortalState({ token: requestToken, data });
  }
  function beginAction(action: string): string | null {
    if (actionLock.current || locked || !portal || !token) return null;
    if (new Date(portal.expiresAt).getTime() <= Date.now()) {
      setActionError(
        "El enlace ha expirado. Solicita a EVGreen una nueva invitación para continuar."
      );
      return null;
    }
    actionLock.current = true;
    setBusy(action);
    setActionError(null);
    return token;
  }
  function finishAction(requestToken: string) {
    actionLock.current = false;
    if (isActive(requestToken)) setBusy(null);
  }
  function handleActionError(
    cause: unknown,
    requestToken: string,
    fallback: string
  ) {
    if (!isActive(requestToken)) return;
    const kind = portalErrorKind(cause);
    const data =
      typeof cause === "object" && cause !== null && "data" in cause
        ? cause.data
        : undefined;
    const code =
      typeof data === "object" && data !== null && "code" in data
        ? data.code
        : undefined;
    if ((kind === "invalid" && code !== "BAD_REQUEST") || kind === "expired") {
      setPortalState(null);
      setLoadError(kind);
    } else setActionError(fallback);
  }

  async function chooseApplicant(applicantType: FeasibilityApplicantType) {
    if (portal?.applicantType === applicantType) return;
    const requestToken = beginAction(`applicant-${applicantType}`);
    if (!requestToken) return;
    try {
      const data = await setApplicant.mutateAsync({
        token: requestToken,
        applicantType,
      });
      updatePortal(data, requestToken);
    } catch (cause) {
      handleActionError(
        cause,
        requestToken,
        "No se pudo guardar el tipo de solicitante. Intenta seleccionarlo nuevamente."
      );
    } finally {
      finishAction(requestToken);
    }
  }

  async function uploadFile(documentType: FeasibilityDocumentType, file: File) {
    if (!privacyConsent) {
      setActionError(
        "Autoriza el tratamiento de los documentos antes de cargar un archivo."
      );
      return;
    }
    const validation = validateFeasibilityFile(file);
    if (validation) {
      setActionError(validation);
      return;
    }
    const mimeType = FEASIBILITY_ALLOWED_MIME_TYPES.find(
      type => type === file.type
    );
    if (!mimeType) {
      setActionError("Formato no permitido. Selecciona un PDF, JPEG o PNG.");
      return;
    }
    const requestToken = beginAction(`upload-${documentType}`);
    if (!requestToken) return;
    try {
      const base64 = await readFileBase64(file);
      if (!isActive(requestToken)) return;
      const data = await upload.mutateAsync({
        token: requestToken,
        documentType,
        fileName: file.name,
        mimeType,
        base64,
        privacyConsent: true,
      });
      updatePortal(data, requestToken);
      if (isActive(requestToken))
        toast.success("Documento guardado. Queda pendiente de revisión.");
    } catch (cause) {
      handleActionError(
        cause,
        requestToken,
        "No fue posible guardar el archivo. El documento anterior se conserva. Vuelve a seleccionarlo para reintentar."
      );
    } finally {
      finishAction(requestToken);
    }
  }

  async function downloadDocument(documentId: number) {
    const requestToken = beginAction(`download-${documentId}`);
    if (!requestToken) return;
    let prepared: ReturnType<typeof prepareFeasibilityDownload> | undefined;
    try {
      prepared = prepareFeasibilityDownload();
      const result = await download.mutateAsync({
        token: requestToken,
        documentId,
      });
      if (!isActive(requestToken)) {
        prepared.cancel();
        return;
      }
      prepared.save(result);
      toast.success(
        prepared.opensViewer
          ? "Documento abierto. Usa Compartir o Guardar para conservarlo."
          : "Descarga preparada."
      );
    } catch (cause) {
      prepared?.cancel();
      handleActionError(
        cause,
        requestToken,
        "No fue posible descargar el documento. Inténtalo de nuevo; si usas Safari, permite abrir una pestaña."
      );
    } finally {
      finishAction(requestToken);
    }
  }

  async function submitDocuments() {
    if (!privacyConsent || !progress?.complete || alreadySubmitted) return;
    const requestToken = beginAction("submit");
    if (!requestToken) return;
    try {
      const data = await submit.mutateAsync({
        token: requestToken,
        privacyConsent: true,
      });
      updatePortal(data, requestToken);
      if (!isActive(requestToken)) return;
      try {
        const refreshed = await loadPortal({ token: requestToken });
        updatePortal(refreshed, requestToken);
      } catch {
        if (isActive(requestToken))
          setActionError(
            "La solicitud fue procesada, pero no se pudo actualizar el estado. Pulsa Actualizar estado para consultar la información más reciente."
          );
      }
    } catch (cause) {
      handleActionError(
        cause,
        requestToken,
        "No fue posible completar el envío. Tus documentos guardados se conservan. Actualiza el estado y vuelve a intentarlo."
      );
    } finally {
      finishAction(requestToken);
    }
  }

  return (
    <div className="min-h-screen bg-[#0a0f1a] text-gray-100 pb-[max(2rem,env(safe-area-inset-bottom))]">
      <header className="border-b border-[#1f2937] bg-[#0a0f1a] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <a
            href="/"
            referrerPolicy="no-referrer"
            className="inline-flex items-center gap-2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-400"
            aria-label="EVGreen, ir al inicio"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600">
              <Zap aria-hidden="true" className="h-5 w-5 text-white" />
            </span>
            <span className="text-lg font-bold tracking-tight text-white">
              EVGreen
            </span>
          </a>
          <span className="flex items-center gap-1.5 text-xs text-gray-400">
            <LockKeyhole aria-hidden="true" className="h-3.5 w-3.5" />
            Portal de documentos
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <a
          href="/"
          referrerPolicy="no-referrer"
          className="mb-7 inline-flex min-h-10 items-center gap-2 rounded text-sm text-gray-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Volver a EVGreen
        </a>
        {loading ? (
          <section
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-[#1f2937] bg-[#111827] p-7 sm:p-10"
          >
            <Loader2
              aria-hidden="true"
              className="mb-5 h-7 w-7 animate-spin text-emerald-400"
            />
            <h1 className="text-xl font-semibold text-white">
              Preparando tu solicitud
            </h1>
            <p className="mt-2 text-sm text-gray-400">
              Estamos verificando el acceso a la documentación.
            </p>
          </section>
        ) : loadError || !portal || !progress ? (
          <section
            aria-labelledby="portal-error-heading"
            className="rounded-2xl border border-[#1f2937] bg-[#111827] p-6 sm:p-10"
          >
            <AlertTriangle
              aria-hidden="true"
              className="mb-5 h-8 w-8 text-amber-300"
            />
            <h1
              id="portal-error-heading"
              className="text-2xl font-semibold text-white"
            >
              {loadError === "expired"
                ? "Este enlace ha expirado"
                : loadError === "invalid"
                  ? "No podemos validar este enlace"
                  : "La solicitud no está disponible"}
            </h1>
            <p
              role="alert"
              className="mt-3 max-w-xl text-sm leading-relaxed text-gray-400"
            >
              {loadError === "expired"
                ? "Por seguridad, el acceso tiene una vigencia limitada. Solicita a tu contacto de EVGreen una nueva invitación para continuar."
                : loadError === "invalid"
                  ? "Usa el enlace completo de tu invitación. Si continúa el problema, solicita a tu contacto de EVGreen que verifique la solicitud o envíe una nueva invitación."
                  : "No fue posible consultar la solicitud en este momento. Puedes reintentar; no se ha confirmado ningún envío de documentos."}
            </p>
            <Button
              type="button"
              variant="outline"
              className={`${secondaryAction} mt-6 w-full sm:w-auto`}
              onClick={() => setReload(value => value + 1)}
              disabled={getPortal.isPending}
            >
              <RefreshCw aria-hidden="true" />
              Volver a intentar
            </Button>
          </section>
        ) : (
          <>
            <div className="mb-7 grid gap-6 lg:grid-cols-[1fr_19rem] lg:items-end">
              <div>
                <p className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-emerald-300">
                  <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  Siguiente paso después de la firma
                </p>
                <h1 className="max-w-xl text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
                  Preparemos el estudio de tu espacio.
                </h1>
                <p className="mt-4 max-w-xl text-sm leading-relaxed text-gray-400 sm:text-base">
                  Carga la documentación para revisar tu solicitud y evaluar la
                  factibilidad de una estación de carga. La viabilidad se
                  determina en el estudio, no al subir los archivos.
                </p>
              </div>
              <div className="rounded-2xl border border-[#1f2937] bg-[#111827] p-5">
                <p className="text-xs text-gray-400">Espacio postulado</p>
                <p className="mt-1 break-words font-semibold text-white [overflow-wrap:anywhere]">
                  {portal.spaceName}
                </p>
                <p className="mt-2 break-words text-xs text-gray-400 [overflow-wrap:anywhere]">
                  {portal.city} · {portal.code}
                </p>
                <p className="mt-3 text-xs text-gray-400">
                  Enlace vigente hasta {formatFeasibilityDate(portal.expiresAt)}
                </p>
              </div>
            </div>

            {expired ? (
              <section
                role="alert"
                className="rounded-2xl border border-amber-400/30 bg-amber-400/5 p-6"
              >
                <h2 className="text-lg font-semibold text-amber-200">
                  El enlace ha expirado
                </h2>
                <p className="mt-2 text-sm text-gray-300">
                  Los documentos ya guardados se conservan. Solicita a tu
                  contacto de EVGreen una nueva invitación para cargar o
                  consultar archivos.
                </p>
              </section>
            ) : (
              <div className="grid gap-6 lg:grid-cols-[1fr_19rem] lg:items-start">
                <div className="min-w-0 space-y-5">
                  <section
                    aria-labelledby="applicant-heading"
                    className="rounded-2xl border border-[#1f2937] bg-[#111827] p-5 sm:p-6"
                  >
                    <h2
                      id="applicant-heading"
                      className="text-lg font-semibold text-white"
                    >
                      1. Tipo de solicitante
                    </h2>
                    <p
                      id="applicant-help"
                      className="mt-2 text-sm text-gray-400"
                    >
                      Selecciona quién aporta el espacio. Puedes cambiarlo; los
                      archivos anteriores se conservan en el historial.
                    </p>
                    <fieldset
                      disabled={locked}
                      aria-describedby="applicant-help"
                      className="mt-4 grid gap-3 sm:grid-cols-2"
                    >
                      <legend className="sr-only">Tipo de solicitante</legend>
                      {(["NATURAL", "JURIDICA"] as const).map(type => {
                        const selected = portal.applicantType === type;
                        const Icon = type === "NATURAL" ? UserRound : Building2;
                        return (
                          <label
                            key={type}
                            className={`flex min-h-20 cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors focus-within:ring-2 focus-within:ring-emerald-400 ${selected ? "border-emerald-500/50 bg-emerald-500/10" : "border-[#374151] bg-[#0a0f1a] hover:border-gray-500"} ${locked ? "cursor-not-allowed opacity-60" : ""}`}
                          >
                            <input
                              type="radio"
                              name="feasibility-applicant-type"
                              value={type}
                              checked={selected}
                              onChange={() => void chooseApplicant(type)}
                              className="h-4 w-4 shrink-0 accent-emerald-500"
                            />
                            <Icon
                              aria-hidden="true"
                              className={`h-5 w-5 shrink-0 ${selected ? "text-emerald-300" : "text-gray-400"}`}
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-white">
                                {type === "NATURAL"
                                  ? "Persona natural"
                                  : "Persona jurídica"}
                              </span>
                              <span className="mt-1 block text-xs text-gray-400">
                                {requiredFeasibilityDocuments(type, portal.requirementsVersion ?? 1).length} documentos requeridos
                              </span>
                            </span>
                            {busy === `applicant-${type}` && (
                              <Loader2
                                aria-hidden="true"
                                className="h-4 w-4 shrink-0 animate-spin text-emerald-300"
                              />
                            )}
                          </label>
                        );
                      })}
                    </fieldset>
                  </section>

                  <section
                    aria-labelledby="privacy-heading"
                    className="rounded-2xl border border-[#1f2937] bg-[#111827] p-5 sm:p-6"
                  >
                    <h2
                      id="privacy-heading"
                      className="text-lg font-semibold text-white"
                    >
                      2. Autorización de documentos
                    </h2>
                    <div className="mt-4 flex items-start gap-3">
                      <input
                        id="feasibility-privacy-consent"
                        type="checkbox"
                        checked={privacyConsent}
                        onChange={event =>
                          setPrivacyConsent(event.target.checked)
                        }
                        disabled={locked}
                        aria-describedby="feasibility-privacy-link"
                        className="mt-1 h-5 w-5 shrink-0 rounded accent-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                      />
                      <label
                        htmlFor="feasibility-privacy-consent"
                        className="cursor-pointer text-sm leading-relaxed text-gray-300"
                      >
                        {FEASIBILITY_PRIVACY_TEXT}
                      </label>
                    </div>
                    <a
                      id="feasibility-privacy-link"
                      href="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                      className="mt-3 inline-flex min-h-10 items-center rounded text-sm text-emerald-300 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                    >
                      Consultar política de privacidad (nueva pestaña)
                    </a>
                  </section>

                  <section
                    aria-labelledby="documents-heading"
                    className="rounded-2xl border border-[#1f2937] bg-[#111827] p-5 sm:p-6"
                  >
                    <h2
                      id="documents-heading"
                      className="text-lg font-semibold text-white"
                    >
                      3. Documentos requeridos
                    </h2>
                    <p className="mt-2 text-sm text-gray-400">
                      PDF, JPEG o PNG · máximo 10 MB por archivo. Cada carga se
                      guarda de inmediato; no necesitas subir todo a la vez.
                    </p>
                    {!portal.applicantType ? (
                      <div
                        role="status"
                        className="mt-5 rounded-xl border border-dashed border-[#374151] bg-[#0a0f1a] p-5 text-sm text-gray-300"
                      >
                        Selecciona el tipo de solicitante para ver tu lista de
                        documentos.
                      </div>
                    ) : (
                      <div className="mt-5 space-y-4">
                        {progress.required.map((type, index) => {
                          const current = progress.current[type];
                          const helpId = `feasibility-document-help-${type}`;
                          const inputId = `feasibility-document-${type}`;
                          const historyCount = portal.documents.filter(
                            document =>
                              document.documentType === type &&
                              document.id !== current?.id
                          ).length;
                          return (
                            <article
                              key={type}
                              className="min-w-0 rounded-xl border border-[#1f2937] bg-[#0a0f1a] p-4"
                            >
                              <div className="flex items-start gap-3">
                                <span
                                  aria-hidden="true"
                                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1f2937] text-xs text-gray-300"
                                >
                                  {index + 1}
                                </span>
                                <h3 className="pt-1 text-sm font-semibold leading-snug text-white">
                                  {FEASIBILITY_DOCUMENT_LABELS[type]}
                                </h3>
                              </div>
                              <p
                                id={helpId}
                                className="mt-3 text-sm leading-relaxed text-gray-400"
                              >
                                {FEASIBILITY_DOCUMENT_HELP[type]}
                              </p>
                              {type === "AUTORIZACION_OPERADOR_RED" && portal.applicantType && (
                                <GridAuthorizationForm
                                  key={`${token}-${portal.applicantType}`}
                                  token={token}
                                  applicantType={portal.applicantType}
                                  disabled={locked || expired}
                                  onBusyChange={value => setBusy(value ? "authorization" : null)}
                                />
                              )}
                              <div className="mt-3">
                                <FeasibilityDocumentStatus
                                  status={current?.reviewStatus}
                                />
                              </div>
                              {current && (
                                <>
                                  <p className="mt-3 break-words text-sm text-gray-200 [overflow-wrap:anywhere]">
                                    {current.fileName}
                                  </p>
                                  <p className="mt-1 text-xs text-gray-400">
                                    Versión {current.version} ·{" "}
                                    {formatFeasibilityDate(current.uploadedAt)}
                                    {historyCount > 0
                                      ? ` · ${historyCount} ${historyCount === 1 ? "versión anterior conservada" : "versiones anteriores conservadas"}`
                                      : ""}
                                  </p>
                                  {current.reviewNote && (
                                    <p
                                      className={`mt-3 whitespace-pre-wrap break-words rounded-lg border p-3 text-sm [overflow-wrap:anywhere] ${current.reviewStatus === "RECHAZADO" ? "border-red-400/20 bg-red-400/5 text-red-200" : "border-[#374151] text-gray-300"}`}
                                    >
                                      <span className="font-medium">
                                        Observación:{" "}
                                      </span>
                                      {current.reviewNote}
                                    </p>
                                  )}
                                </>
                              )}
                              <label htmlFor={inputId} className="sr-only">
                                {current ? "Reemplazar" : "Cargar"}{" "}
                                {FEASIBILITY_DOCUMENT_LABELS[type]}
                              </label>
                              <input
                                ref={element => {
                                  fileInputs.current[type] = element;
                                }}
                                id={inputId}
                                type="file"
                                accept="application/pdf,image/jpeg,image/png"
                                disabled={locked || !privacyConsent}
                                aria-describedby={helpId}
                                className="sr-only"
                                tabIndex={-1}
                                onChange={event => {
                                  const file = event.target.files?.[0];
                                  event.target.value = "";
                                  if (file) void uploadFile(type, file);
                                }}
                              />
                              <div
                                className={`mt-4 grid gap-2 ${current ? "sm:grid-cols-2" : ""}`}
                              >
                                <Button
                                  type="button"
                                  onClick={() =>
                                    fileInputs.current[type]?.click()
                                  }
                                  disabled={locked || !privacyConsent}
                                  aria-label={`${current ? "Reemplazar" : "Cargar"} ${FEASIBILITY_DOCUMENT_LABELS[type]}`}
                                  aria-busy={busy === `upload-${type}`}
                                  className={primaryAction}
                                >
                                  {busy === `upload-${type}` ? (
                                    <Loader2
                                      aria-hidden="true"
                                      className="animate-spin"
                                    />
                                  ) : (
                                    <Upload aria-hidden="true" />
                                  )}
                                  {busy === `upload-${type}`
                                    ? "Guardando archivo…"
                                    : current
                                      ? "Reemplazar"
                                      : "Cargar documento"}
                                </Button>
                                {current && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() =>
                                      void downloadDocument(current.id)
                                    }
                                    disabled={locked}
                                    aria-label={`Descargar ${FEASIBILITY_DOCUMENT_LABELS[type]}, versión ${current.version}`}
                                    className={secondaryAction}
                                  >
                                    {busy === `download-${current.id}` ? (
                                      <Loader2
                                        aria-hidden="true"
                                        className="animate-spin"
                                      />
                                    ) : (
                                      <Download aria-hidden="true" />
                                    )}
                                    Descargar
                                  </Button>
                                )}
                              </div>
                              {current && (
                                <p className="mt-3 text-xs leading-relaxed text-gray-400">
                                  Reemplazar conserva el archivo original en el
                                  historial. La nueva versión quedará pendiente
                                  de revisión.
                                </p>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                    {!privacyConsent && portal.applicantType && (
                      <p role="status" className="mt-4 text-xs text-amber-200">
                        Marca la autorización de documentos para habilitar la
                        carga.
                      </p>
                    )}
                  </section>
                  {actionError && (
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-400/5 p-4 text-sm text-red-200"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0"
                      />
                      {actionError}
                    </p>
                  )}
                </div>

                <aside className="min-w-0 space-y-4 lg:sticky lg:top-6">
                  <section
                    aria-labelledby="progress-heading"
                    className="rounded-2xl border border-emerald-500/25 bg-[#111827] p-5 sm:p-6"
                  >
                    <p className="text-xs font-medium uppercase tracking-wider text-emerald-300">
                      Tu progreso
                    </p>
                    <h2
                      id="progress-heading"
                      className="mt-3 text-2xl font-semibold tracking-tight text-white"
                    >
                      {portal.applicantType
                        ? `${progress.ready} de ${progress.required.length}`
                        : "Elige tu perfil"}
                    </h2>
                    <p className="mt-1 text-sm text-gray-400">
                      Documentos listos para enviar
                    </p>
                    <div
                      role="progressbar"
                      aria-label="Documentos requeridos listos para enviar"
                      aria-valuemin={0}
                      aria-valuemax={progress.required.length || 1}
                      aria-valuenow={progress.ready}
                      aria-valuetext={
                        portal.applicantType
                          ? `${progress.ready} de ${progress.required.length} documentos listos para enviar`
                          : "Selecciona el tipo de solicitante"
                      }
                      className="mt-4 h-2 overflow-hidden rounded-full bg-[#1f2937]"
                    >
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{
                          width: progress.required.length
                            ? `${(progress.ready / progress.required.length) * 100}%`
                            : "0%",
                        }}
                      />
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-gray-400">
                      {progress.received} recibidos · {progress.approved}{" "}
                      aprobados. Los recibidos aún deben revisarse; corrige los
                      rechazados antes de enviar.
                    </p>
                    <div aria-live="polite" className="mt-5">
                      {alreadySubmitted ? (
                        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3">
                          <p className="flex items-start gap-2 text-sm font-medium text-emerald-200">
                            <CheckCircle2
                              aria-hidden="true"
                              className="mt-0.5 h-4 w-4 shrink-0"
                            />
                            {portal.status === "COMPLETO"
                              ? "Revisión documental completa"
                              : "Documentos en revisión"}
                          </p>
                          <p className="mt-2 text-xs leading-relaxed text-gray-300">
                            {portal.status === "COMPLETO"
                              ? "La revisión de documentos está completa. La viabilidad técnica y las siguientes etapas se informarán por separado."
                              : "Nuestro equipo revisará los documentos recibidos. Esto todavía no confirma la factibilidad del espacio."}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs leading-relaxed text-gray-400">
                          {progress.complete
                            ? "Tu lista está completa. Confirma el envío para iniciar la revisión documental."
                            : "Carga todos los documentos requeridos y reemplaza los que necesitan corrección."}
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      onClick={() => void submitDocuments()}
                      disabled={
                        locked ||
                        !progress.complete ||
                        !privacyConsent ||
                        alreadySubmitted
                      }
                      aria-busy={busy === "submit"}
                      className={`${primaryAction} mt-4 w-full`}
                    >
                      {busy === "submit" ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                      ) : (
                        <ArrowRight aria-hidden="true" />
                      )}
                      {busy === "submit"
                        ? "Enviando a revisión…"
                        : alreadySubmitted
                          ? "Documentación enviada"
                          : "Completar y enviar documentos"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setReload(value => value + 1)}
                      disabled={locked}
                      className={`${secondaryAction} mt-2 w-full`}
                    >
                      <RefreshCw aria-hidden="true" />
                      Actualizar estado
                    </Button>
                    <p className="mt-3 text-xs leading-relaxed text-gray-400">
                      Los archivos guardados permanecen al salir. No compartas
                      tu enlace de acceso.
                    </p>
                  </section>
                  <section className="rounded-2xl border border-[#1f2937] p-5">
                    <h2 className="text-sm font-semibold text-white">
                      Qué sigue
                    </h2>
                    <ol className="mt-3 space-y-3 text-xs leading-relaxed text-gray-400">
                      <li>
                        <span className="font-medium text-gray-200">
                          01 · Documentos.
                        </span>{" "}
                        Verificamos la información del solicitante y del predio.
                      </li>
                      <li>
                        <span className="font-medium text-gray-200">
                          02 · Factibilidad.
                        </span>{" "}
                        Evaluamos las condiciones técnicas del espacio.
                      </li>
                      <li>
                        <span className="font-medium text-gray-200">
                          03 · Inversión, si es viable.
                        </span>{" "}
                        Se evalúan la financiación y los acuerdos necesarios
                        antes de instalar.
                      </li>
                    </ol>
                  </section>
                </aside>
              </div>
            )}
          </>
        )}
        <footer className="mt-8 border-t border-[#1f2937] pt-5 text-xs leading-relaxed text-gray-500">
          EVGreen · Green House Project S.A.S. · La entrega de documentos no
          garantiza viabilidad, financiación ni instalación.
        </footer>
      </main>
    </div>
  );
}
