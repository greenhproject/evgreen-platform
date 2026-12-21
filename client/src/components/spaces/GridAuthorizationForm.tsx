import { useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileText,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import {
  GRID_AUTHORIZATION_CONFIRMATION,
  GRID_AUTHORIZATION_DEFAULT_OPERATOR,
  GRID_AUTHORIZATION_ENGINEER,
  gridAuthorizationFieldsSchema,
  validateGridAuthorizationFields,
  type GridAuthorizationDraft,
  type GridAuthorizationFields,
} from "@shared/space-grid-authorization";
import { prepareFeasibilityDownload } from "./SpaceFeasibilityPanel";

export type GridAuthorizationFormProps = {
  token: string;
  applicantType: "NATURAL" | "JURIDICA";
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
};

type FieldErrors = Partial<Record<keyof GridAuthorizationFields, string>>;
type PendingAction = {
  token: string;
  applicantType: GridAuthorizationFormProps["applicantType"];
  finished: boolean;
  cancel?: () => void;
};

const actionClass =
  "h-auto min-h-12 w-full whitespace-normal rounded-xl px-4 py-3 focus-visible:ring-emerald-400/70 sm:w-auto";
const inputClass =
  "mt-2 block min-h-12 w-full min-w-0 rounded-xl border border-[#374151] bg-[#0a0f1a] px-3 py-3 text-base text-gray-100 placeholder:text-gray-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/40 disabled:cursor-not-allowed disabled:opacity-60";

/** Changing identity discards all in-memory personal data and confirmation. */
export function GridAuthorizationForm(props: GridAuthorizationFormProps) {
  const activeIdentity = useRef({
    token: props.token,
    applicantType: props.applicantType,
  });
  activeIdentity.current = {
    token: props.token,
    applicantType: props.applicantType,
  };
  return (
    <AuthorizationFormSession
      key={JSON.stringify([props.token, props.applicantType])}
      {...props}
      isCurrentIdentity={(requestToken, requestType) =>
        activeIdentity.current.token === requestToken &&
        activeIdentity.current.applicantType === requestType
      }
    />
  );
}

function AuthorizationFormSession({
  token,
  applicantType,
  disabled = false,
  onBusyChange,
  isCurrentIdentity,
}: GridAuthorizationFormProps & {
  isCurrentIdentity: (
    requestToken: string,
    requestType: GridAuthorizationFormProps["applicantType"]
  ) => boolean;
}) {
  // Mutations keep the bearer token in POST bodies, never in a query URL.
  const draftMutation =
    trpc.spaceFeasibility.getAuthorizationDraft.useMutation();
  const downloadMutation =
    trpc.spaceFeasibility.downloadAuthorizationTemplate.useMutation();
  const id = useId();
  const [opened, setOpened] = useState(false);
  const [fields, setFields] = useState<GridAuthorizationFields | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<"draft" | "download" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [confirmationError, setConfirmationError] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const mounted = useRef(false);
  const activeToken = useRef(token);
  const activeApplicantType = useRef(applicantType);
  const pending = useRef<PendingAction | null>(null);
  const busyCallback = useRef(onBusyChange);
  busyCallback.current = onBusyChange;
  activeToken.current = token;
  activeApplicantType.current = applicantType;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const request = pending.current;
      if (request && !request.finished) {
        // Close a reserved Safari tab immediately; a late response cannot save.
        request.cancel?.();
        request.finished = true;
        pending.current = null;
        busyCallback.current?.(false);
      }
    };
  }, []);

  // The parent's disabled flag may include this component's own busy state.
  // It only locks controls: never hide/reset the open form or release a request.
  const locked = disabled || busy !== null;

  function isActive(request: PendingAction) {
    return (
      mounted.current &&
      !request.finished &&
      pending.current === request &&
      activeToken.current === request.token &&
      activeApplicantType.current === request.applicantType &&
      isCurrentIdentity(request.token, request.applicantType)
    );
  }

  function beginAction(kind: "draft" | "download"): PendingAction | null {
    if (!mounted.current || locked || pending.current || !token) return null;
    const request: PendingAction = { token, applicantType, finished: false };
    pending.current = request;
    setBusy(kind);
    setError(null);
    setDownloadNotice(null);
    busyCallback.current?.(true);
    return request;
  }

  function finishAction(request: PendingAction) {
    if (request.finished) return;
    request.finished = true;
    if (pending.current === request) {
      pending.current = null;
      if (mounted.current) setBusy(null);
      busyCallback.current?.(false);
    }
  }

  async function prepareDraft() {
    const request = beginAction("draft");
    if (!request) return;
    setOpened(true);
    setFields(null);
    setConfirmed(false);
    setFieldErrors({});
    setConfirmationError(false);
    try {
      const draft: GridAuthorizationDraft = await draftMutation.mutateAsync({
        token: request.token,
      });
      if (!isActive(request)) return;
      if (draft.applicantType !== request.applicantType) {
        setError(
          "El tipo de solicitante cambió. Actualiza el portal para preparar la autorización con el tipo vigente."
        );
        return;
      }
      // Required data may legitimately be empty in a draft; validate on download.
      setFields({
        ...draft.fields,
        gridOperator:
          draft.fields.gridOperator.trim() ||
          GRID_AUTHORIZATION_DEFAULT_OPERATOR,
      });
    } catch {
      if (isActive(request))
        setError(
          "No fue posible preparar los datos de la autorización. Vuelve a intentarlo; si el problema continúa, solicita que verifiquen la vigencia de tu invitación."
        );
    } finally {
      finishAction(request);
    }
  }

  function updateField<K extends keyof GridAuthorizationFields>(
    name: K,
    value: GridAuthorizationFields[K]
  ) {
    if (locked || pending.current) return;
    setFields(previous =>
      previous ? { ...previous, [name]: value } : previous
    );
    setConfirmed(false);
    setConfirmationError(false);
    setFieldErrors({});
    setError(null);
    setDownloadNotice(null);
  }

  async function downloadPdf() {
    if (locked || pending.current || !fields) return;
    const parsed = gridAuthorizationFieldsSchema.safeParse(fields);
    const errors: FieldErrors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const name = issue.path[0] as keyof GridAuthorizationFields;
        if (name in fields) {
          errors[name] = fields[name].trim()
            ? "Revisa este dato: respeta la longitud indicada y no uses saltos de línea ni caracteres de control."
            : "Completa este dato.";
        }
      }
    }
    if (applicantType === "JURIDICA") {
      if (!fields.companyName.trim())
        errors.companyName = "Completa la razón social del propietario.";
      if (!fields.companyNit.trim())
        errors.companyNit = "Completa el NIT del propietario.";
    }
    setFieldErrors(errors);
    setConfirmationError(!confirmed);
    if (!parsed.success || Object.keys(errors).length > 0 || !confirmed) {
      setError(
        "Revisa los campos señalados y confirma los datos antes de descargar."
      );
      setDownloadNotice(null);
      return;
    }
    // Reuse the shared business validator, including legal-entity requirements.
    let validatedFields: GridAuthorizationFields;
    try {
      validatedFields = validateGridAuthorizationFields(
        parsed.data,
        applicantType
      );
    } catch {
      setError(
        "Revisa los datos del propietario antes de descargar la autorización."
      );
      return;
    }
    const request = beginAction("download");
    if (!request) return;
    let prepared: ReturnType<typeof prepareFeasibilityDownload> | undefined;
    try {
      // Reserve the iOS/Safari viewer synchronously within the user's click.
      prepared = prepareFeasibilityDownload();
      request.cancel = () => prepared?.cancel();
      const result = await downloadMutation.mutateAsync({
        token: request.token,
        fields: validatedFields,
        confirmed: true,
        applicantType: request.applicantType,
      });
      if (!isActive(request)) {
        prepared.cancel();
        return;
      }
      if (result.mimeType !== "application/pdf") throw new Error("Invalid PDF");
      prepared.save(result);
      request.cancel = undefined;
      setDownloadNotice(
        prepared.opensViewer
          ? "PDF abierto. Usa Compartir o Guardar para conservarlo. Aún debes firmarlo y cargarlo en esta misma tarjeta."
          : "Descarga del PDF preparada. Aún debes firmarlo y cargarlo en esta misma tarjeta."
      );
    } catch {
      prepared?.cancel();
      if (isActive(request))
        setError(
          "No fue posible descargar el PDF. Tus datos siguen en este formulario: vuelve a pulsar Descargar PDF para firmar. Si usas Safari, permite abrir una pestaña. Si cambió el tipo de solicitante, actualiza el portal."
        );
    } finally {
      finishAction(request);
    }
  }

  function textField(
    name: Exclude<keyof GridAuthorizationFields, "ownerDocumentType">,
    label: string,
    maxLength: number,
    required = true,
    hint?: string
  ) {
    const fieldId = `${id}-${name}`;
    return (
      <div className="min-w-0">
        <label
          htmlFor={fieldId}
          className="block text-sm font-medium text-gray-200"
        >
          {label}
          {required ? " *" : " (opcional)"}
        </label>
        <input
          id={fieldId}
          type="text"
          value={fields?.[name] ?? ""}
          onChange={event => updateField(name, event.target.value)}
          disabled={locked}
          required={required}
          maxLength={maxLength}
          autoComplete="off"
          aria-invalid={Boolean(fieldErrors[name])}
          aria-describedby={
            [
              hint ? `${fieldId}-hint` : null,
              fieldErrors[name] ? `${fieldId}-error` : null,
            ]
              .filter(Boolean)
              .join(" ") || undefined
          }
          className={inputClass}
        />
        {hint && (
          <p
            id={`${fieldId}-hint`}
            className="mt-1.5 text-xs leading-relaxed text-gray-400"
          >
            {hint}
          </p>
        )}
        {fieldErrors[name] && (
          <p id={`${fieldId}-error`} className="mt-1.5 text-sm text-red-200">
            {fieldErrors[name]}
          </p>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label="Preparar autorización del operador de red"
      aria-busy={busy !== null}
      className="mt-4 min-w-0 rounded-xl border border-emerald-500/25 bg-[#111827] p-4 text-gray-100"
    >
      <p className="text-sm leading-relaxed text-gray-300">
        Verifica que estos datos correspondan al propietario o representante
        legal. Si hay varios propietarios deben autorizar quienes correspondan.
      </p>
      <p className="mt-2 text-sm font-medium text-emerald-200">
        Descarga, firma y luego carga la autorización en esta misma tarjeta.
      </p>
      {!fields && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void prepareDraft()}
          disabled={locked || !token}
          aria-expanded={opened}
          aria-controls={`${id}-editor`}
          className={`${actionClass} mt-4 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/10 hover:text-emerald-100`}
        >
          {busy === "draft" ? (
            <Loader2 aria-hidden="true" className="shrink-0 animate-spin" />
          ) : opened ? (
            <RefreshCw aria-hidden="true" className="shrink-0" />
          ) : (
            <FileText aria-hidden="true" className="shrink-0" />
          )}
          {busy === "draft"
            ? "Preparando autorización…"
            : opened
              ? "Reintentar preparación de autorización"
              : "Preparar autorización para firmar"}
        </Button>
      )}
      <div id={`${id}-editor`} hidden={!opened}>
        {busy === "draft" && (
          <p role="status" className="mt-3 text-sm text-gray-300">
            Cargando datos para que los revises…
          </p>
        )}
        {fields && (
          <div className="mt-5 space-y-5">
            <fieldset disabled={locked} className="min-w-0 space-y-4">
              <legend className="mb-3 text-sm font-semibold text-white">
                Datos de quien autoriza
              </legend>
              <p className="text-xs text-gray-400">
                Los campos con * son obligatorios. Puedes corregir todos los
                datos del propietario y del predio.
              </p>
              <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                {textField(
                  "ownerName",
                  applicantType === "JURIDICA"
                    ? "Nombre completo del representante legal"
                    : "Nombre completo del propietario o representante legal",
                  255
                )}
                <div className="min-w-0">
                  <label
                    htmlFor={`${id}-ownerDocumentType`}
                    className="block text-sm font-medium text-gray-200"
                  >
                    Tipo de documento de quien autoriza *
                  </label>
                  <select
                    id={`${id}-ownerDocumentType`}
                    value={fields.ownerDocumentType}
                    onChange={event =>
                      updateField(
                        "ownerDocumentType",
                        event.target
                          .value as GridAuthorizationFields["ownerDocumentType"]
                      )
                    }
                    disabled={locked}
                    required
                    aria-invalid={Boolean(fieldErrors.ownerDocumentType)}
                    aria-describedby={
                      fieldErrors.ownerDocumentType
                        ? `${id}-ownerDocumentType-error`
                        : undefined
                    }
                    className={inputClass}
                  >
                    <option value="C.C.">Cédula de ciudadanía (C.C.)</option>
                    <option value="C.E.">Cédula de extranjería (C.E.)</option>
                    <option value="Pasaporte">Pasaporte</option>
                  </select>
                  {fieldErrors.ownerDocumentType && (
                    <p
                      id={`${id}-ownerDocumentType-error`}
                      className="mt-1.5 text-sm text-red-200"
                    >
                      {fieldErrors.ownerDocumentType}
                    </p>
                  )}
                </div>
                {textField(
                  "ownerDocument",
                  "Número de documento de quien autoriza",
                  50
                )}
                {applicantType === "JURIDICA" && (
                  <>
                    {textField(
                      "companyName",
                      "Razón social del propietario",
                      255
                    )}
                    {textField("companyNit", "NIT del propietario", 50)}
                  </>
                )}
                {textField("city", "Ciudad o municipio del predio", 100)}
                {textField("department", "Departamento", 100, false)}
                {textField("address", "Dirección del predio", 500)}
                {textField(
                  "propertyId",
                  "Identificación del predio",
                  120,
                  true,
                  "Matrícula inmobiliaria o cédula catastral."
                )}
                {textField("gridOperator", "Operador de red", 160)}
              </div>
            </fieldset>
            <div className="rounded-xl border border-[#374151] bg-[#0a0f1a] p-3 text-sm leading-relaxed text-gray-300">
              <p className="font-medium text-emerald-200">
                Profesional autorizado · datos fijos
              </p>
              <p className="mt-2 break-words">
                {GRID_AUTHORIZATION_ENGINEER.name}
              </p>
              <p>Documento: {GRID_AUTHORIZATION_ENGINEER.document}</p>
              <p>
                Matrícula profesional:{" "}
                {GRID_AUTHORIZATION_ENGINEER.registration}
              </p>
              <p className="mt-2 break-words">
                {GRID_AUTHORIZATION_ENGINEER.company} ·{" "}
                {GRID_AUTHORIZATION_ENGINEER.businessLine}
              </p>
              <p>NIT: {GRID_AUTHORIZATION_ENGINEER.nit}</p>
            </div>
            <p className="text-xs leading-relaxed text-gray-400">
              Fecha de expedición: se genera al descargar, hora de Colombia.
            </p>
            <label
              htmlFor={`${id}-confirmed`}
              className={`flex min-h-12 cursor-pointer items-start gap-2 rounded-xl border border-[#374151] bg-[#0a0f1a] p-3 text-sm leading-relaxed text-gray-200 focus-within:ring-2 focus-within:ring-emerald-400 ${locked ? "cursor-not-allowed opacity-60" : ""}`}
            >
              <span className="flex min-h-12 min-w-12 shrink-0 items-center justify-center">
                <input
                  id={`${id}-confirmed`}
                  type="checkbox"
                  checked={confirmed}
                  disabled={locked}
                  onChange={event => {
                    if (locked || pending.current) return;
                    setConfirmed(event.target.checked);
                    setConfirmationError(false);
                    setError(null);
                  }}
                  aria-invalid={confirmationError}
                  aria-describedby={
                    confirmationError ? `${id}-confirmation-error` : undefined
                  }
                  className="h-6 w-6 rounded accent-emerald-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                />
              </span>
              <span className="min-w-0 py-2">
                {GRID_AUTHORIZATION_CONFIRMATION}
              </span>
            </label>
            {confirmationError && (
              <p
                id={`${id}-confirmation-error`}
                className="text-sm text-red-200"
              >
                Marca la confirmación después de revisar los datos.
              </p>
            )}
            <Button
              type="button"
              onClick={() => void downloadPdf()}
              disabled={locked}
              className={`${actionClass} bg-emerald-600 text-white hover:bg-emerald-700`}
            >
              {busy === "download" ? (
                <Loader2 aria-hidden="true" className="shrink-0 animate-spin" />
              ) : (
                <Download aria-hidden="true" className="shrink-0" />
              )}
              {busy === "download"
                ? "Preparando PDF…"
                : "Descargar PDF para firmar"}
            </Button>
            {busy === "download" && (
              <p role="status" className="text-sm text-gray-300">
                Generando el formato sin firma. Conserva esta pantalla abierta…
              </p>
            )}
          </div>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-sm text-red-200"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>{error}</span>
        </p>
      )}
      {downloadNotice && (
        <p
          role="status"
          className="mt-4 text-sm leading-relaxed text-emerald-200"
        >
          {downloadNotice}
        </p>
      )}
    </section>
  );
}
