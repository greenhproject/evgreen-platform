import { useEffect, useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export interface StationOwnershipPanelProps {
  stationId: number;
  ownerId: number;
  disabled?: boolean;
  onReassigned: (ownerId: number) => void;
  onBusyChange?: (busy: boolean) => void;
}

export interface StationOwnerOption {
  id: number;
  name: string | null;
  email: string | null;
  companyName: string | null;
  role: string;
}

export const OWNER_SEARCH_DELAY_MS = 250;
export function normalizeOwnerSearch(query: string) {
  const trimmed = query.trim();
  return trimmed.length >= 2 ? trimmed : "";
}

export function isOwnershipReasonValid(reason: string) {
  const length = reason.trim().length;
  return length >= 5 && length <= 500;
}

export function canConfirmOwnership(input: {
  isAdmin: boolean;
  ready: boolean;
  busy: boolean;
  disabled: boolean;
  blockReason: string | null;
  currentOwnerId: number;
  newOwnerId: number | null;
  reason: string;
  confirmed: boolean;
}) {
  return input.isAdmin && input.ready && !input.busy && !input.disabled &&
    input.blockReason === null && input.newOwnerId !== null &&
    input.newOwnerId !== input.currentOwnerId &&
    isOwnershipReasonValid(input.reason) && input.confirmed;
}

interface OwnershipAttemptInput {
  stationId: number;
  expectedOwnerId: number;
  newOwnerId: number;
  reason: string;
}
export interface OwnershipAttempt {
  key: string;
  requestId: string;
}

/** Reutiliza el UUID sólo para reintentos del mismo cambio, nunca entre cambios. */
export function getOwnershipAttempt(
  previous: OwnershipAttempt | null,
  input: OwnershipAttemptInput,
  createId: () => string = () => crypto.randomUUID(),
): OwnershipAttempt {
  const key = JSON.stringify([input.stationId, input.expectedOwnerId, input.newOwnerId, input.reason.trim()]);
  return previous?.key === key ? previous : { key, requestId: createId() };
}

/** Nunca renderiza mensajes técnicos, SQL, datos internos ni errores de transporte. */
export function ownershipSafeError(error: unknown) {
  const code = (error as { data?: { code?: string } } | null)?.data?.code;
  switch (code) {
    case "CONFLICT":
      return "El propietario actual o las condiciones cambiaron. Revisa el propietario y confirma de nuevo antes de reintentar.";
    case "FORBIDDEN":
    case "UNAUTHORIZED":
      return "Sólo administradores pueden reasignar el propietario. Verifica tu sesión e inténtalo de nuevo.";
    case "NOT_FOUND":
      return "La estación o el propietario seleccionado ya no están disponibles. Actualiza la información antes de reintentar.";
    case "BAD_REQUEST":
      return "No se pudo aplicar este cambio. Revisa el propietario seleccionado y el motivo antes de reintentar.";
    default:
      return "No se pudo confirmar la reasignación. Se conservaron el propietario seleccionado y el motivo; puedes reintentar.";
  }
}

function ownerLabel(owner: StationOwnerOption) {
  return owner.name?.trim() || owner.companyName?.trim() || owner.email?.trim() || "Usuario sin nombre";
}

function OwnerIdentity({ owner }: { owner: StationOwnerOption }) {
  return (
    <span className="flex min-w-0 flex-col gap-1 text-left [overflow-wrap:anywhere]">
      <span className="font-medium">{ownerLabel(owner)}</span>
      {owner.email && <span className="text-sm text-muted-foreground">{owner.email}</span>}
      {owner.companyName && <span className="text-sm text-muted-foreground">{owner.companyName}</span>}
      <span className="text-xs text-muted-foreground">
        {owner.role === "admin" ? "Administrador" : owner.role === "investor" ? "Inversionista" : "Propietario"}
      </span>
    </span>
  );
}

function ownershipDate(value: string | Date | null) {
  if (!value) return "Fecha no disponible";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Fecha no disponible" : `${date.toLocaleString("es-CO", { timeZone: "America/Bogota" })} (Colombia)`;
}

export function StationOwnershipPanel({
  stationId, ownerId, disabled = false, onReassigned, onBusyChange,
}: StationOwnershipPanelProps) {
  const ids = useId();
  const utils = trpc.useUtils();
  // Usa la caché de auth.me sin provocar redirecciones ni cargar usuarios globales.
  const auth = trpc.auth.me.useQuery(undefined, { retry: false, refetchOnWindowFocus: false });
  const isAdmin = auth.data?.role === "admin" && !auth.isError;
  const ownership = trpc.stations.ownership.get.useQuery({ stationId }, {
    enabled: isAdmin,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selectedOwner, setSelectedOwner] = useState<StationOwnerOption | null>(null);
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const attemptRef = useRef<OwnershipAttempt | null>(null);
  const inFlightRef = useRef(false);
  const busyCallbackRef = useRef(onBusyChange);
  busyCallbackRef.current = onBusyChange;
  const mutation = trpc.stations.ownership.reassign.useMutation({ retry: false });
  const busy = submitting || mutation.isPending;
  const currentOwnerId = ownership.data?.ownerId ?? ownerId;
  const currentOwner = ownership.data?.owner;
  const blockReason = ownership.data?.blockReason ?? null;
  const normalizedQuery = normalizeOwnerSearch(query);
  const ready = isAdmin && !!ownership.data && !ownership.isError && !ownership.isFetching;
  const canSearch = ready && !disabled && !busy && normalizedQuery !== "" && normalizedQuery === debouncedQuery;
  const owners = trpc.stations.ownership.searchOwners.useQuery({ stationId, query: debouncedQuery }, {
    enabled: canSearch,
    retry: false,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedQuery(normalizeOwnerSearch(query)), OWNER_SEARCH_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [query]);

  useEffect(() => {
    setConfirmed(false);
    attemptRef.current = null;
  }, [currentOwnerId]);

  useEffect(() => () => { busyCallbackRef.current?.(false); }, []);

  const resetAttempt = () => {
    attemptRef.current = null;
    setConfirmed(false);
    setErrorMessage(null);
    setNotice(null);
  };

  const allowConfirm = canConfirmOwnership({
    isAdmin, ready, busy, disabled, blockReason, currentOwnerId,
    newOwnerId: selectedOwner?.id ?? null, reason, confirmed,
  });

  const handleConfirm = async () => {
    // Sólo se invoca desde el botón explícito; protege también los dobles clics.
    if (!allowConfirm || !selectedOwner || inFlightRef.current) return;
    inFlightRef.current = true;
    setSubmitting(true);
    busyCallbackRef.current?.(true);
    setErrorMessage(null);
    setNotice(null);
    const input = { stationId, expectedOwnerId: currentOwnerId, newOwnerId: selectedOwner.id, reason: reason.trim() };
    try {
      attemptRef.current = getOwnershipAttempt(attemptRef.current, input);
      const result = await mutation.mutateAsync({ ...input, requestId: attemptRef.current.requestId, confirmed: true });
      onReassigned(result.ownerId);
      setSelectedOwner(null);
      setQuery("");
      setDebouncedQuery("");
      setReason("");
      setConfirmed(false);
      attemptRef.current = null;
      // Marcar las cachés de inversionistas como obsoletas sin disparar consultas de otro rol.
      const refreshed = await Promise.allSettled([
        utils.stations.ownership.get.invalidate({ stationId }),
        utils.stations.listAll.invalidate(),
        utils.stations.listOwned.invalidate(undefined, { refetchType: "none" }),
        utils.investorStats.getStats.invalidate(undefined, { refetchType: "none" }),
        utils.dashboard.investorMetrics.invalidate(undefined, { refetchType: "none" }),
      ]);
      setNotice(result.changed
        ? `Propietario reasignado${result.effectiveAt ? ` desde ${ownershipDate(result.effectiveAt)}` : ""}. Los demás campos siguen pendientes hasta Guardar cambios.`
        : "La reasignación ya estaba aplicada. Los demás campos siguen pendientes hasta Guardar cambios.");
      if (refreshed.some((item) => item.status === "rejected")) {
        setNotice("Reasignación confirmada. No se pudo actualizar toda la información; vuelve a consultar el historial. Los demás campos no se guardaron.");
      }
    } catch (error) {
      setErrorMessage(ownershipSafeError(error));
      if ((error as { data?: { code?: string } } | null)?.data?.code === "CONFLICT") {
        setConfirmed(false);
        // Conservar objetivo y motivo; mostrar el propietario canónico antes de otro intento.
        await ownership.refetch().catch(() => undefined);
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
      busyCallbackRef.current?.(false);
    }
  };

  return (
    <section aria-labelledby={`${ids}-title`} className="min-w-0 space-y-4 rounded-xl border bg-muted/20 p-3 sm:p-4">
      <h4 id={`${ids}-title`} className="font-semibold">Propietario administrador / inversionista</h4>
      <p className="text-sm text-muted-foreground">
        Este cambio afecta al propietario de la estación, no al dueño del predio, al tenant (organización) ni a las participaciones.
        No cambia las tarifas ni los saldos o liquidaciones anteriores. El historial se conserva.
      </p>
      {!isAdmin ? (
        <div className="space-y-2">
          <Label htmlFor={`${ids}-owner-id`}>Propietario actual (ID)</Label>
          <Input id={`${ids}-owner-id`} value={ownerId} readOnly className="min-h-11" />
          <p className="text-sm text-muted-foreground" role="status">
            {auth.isPending ? "Verificando permisos…" : "Sólo administradores pueden cambiar el propietario y consultar su historial."}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-2 rounded-lg bg-background p-3">
            <p className="text-xs font-medium text-muted-foreground">Propietario actual</p>
            {ownership.isError ? (
              <div role="alert" className="space-y-2 text-sm">
                <p>No se pudo consultar el propietario y su historial.</p>
                <Button type="button" variant="outline" className="min-h-11" disabled={disabled || busy || ownership.isFetching} onClick={() => void ownership.refetch()}>Reintentar consulta</Button>
              </div>
            ) : !ownership.data ? <p role="status" className="text-sm">Cargando propietario…</p>
              : currentOwner ? <OwnerIdentity owner={currentOwner} />
                : <p className="text-sm">Propietario sin información de perfil disponible.</p>}
          </div>
          {blockReason !== null && <p role="alert" className="break-words rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">Reasignación bloqueada: {blockReason}</p>}
          <div className="space-y-2">
            <Label htmlFor={`${ids}-search`}>Buscar nuevo propietario por nombre, email o empresa</Label>
            <Input
              id={`${ids}-search`} value={query} autoComplete="off" className="min-h-11 text-base sm:text-sm"
              placeholder="Escribe al menos 2 caracteres"
              disabled={!ready || disabled || busy}
              aria-describedby={`${ids}-search-help`}
              aria-controls={`${ids}-results`}
              onChange={(event) => { setQuery(event.target.value); setNotice(null); }}
              onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
            />
            <p id={`${ids}-search-help`} className="text-xs text-muted-foreground">Sólo se consultan coincidencias; máximo 15 resultados. Selecciona una persona de la lista.</p>
            <div id={`${ids}-results`} className="min-w-0 space-y-2">
              {normalizedQuery && normalizedQuery !== debouncedQuery && <p role="status" className="text-sm text-muted-foreground">Esperando búsqueda…</p>}
              {canSearch && owners.isFetching && <p role="status" className="text-sm text-muted-foreground">Buscando propietarios…</p>}
              {canSearch && owners.isError && <div role="alert" className="space-y-2 text-sm">
                <p>No se pudo buscar propietarios. Inténtalo de nuevo.</p>
                <Button type="button" variant="outline" className="min-h-11" onClick={() => void owners.refetch()}>Reintentar búsqueda</Button>
              </div>}
              {canSearch && !owners.isFetching && !owners.isError && owners.data?.length === 0 && <p role="status" className="text-sm text-muted-foreground">No se encontraron propietarios para esta búsqueda.</p>}
              {canSearch && !owners.isError && !owners.isFetching && !!owners.data?.length && (
                <ul aria-label="Resultados de propietarios" className="space-y-2">
                  {owners.data.slice(0, 15).map((owner) => (
                    <li key={owner.id}>
                      <button
                        type="button" className="min-h-11 w-full min-w-0 rounded-lg border bg-background p-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        aria-pressed={selectedOwner?.id === owner.id}
                        disabled={owner.id === currentOwnerId || busy || disabled}
                        onClick={() => { resetAttempt(); setSelectedOwner(owner); }}
                      >
                        <OwnerIdentity owner={owner} />
                        {owner.id === currentOwnerId && <span className="text-xs text-muted-foreground">Propietario actual</span>}
                        {selectedOwner?.id === owner.id && <span className="text-xs font-medium text-primary">Seleccionado</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {selectedOwner && (
            <div className="space-y-3 rounded-lg border border-primary/30 p-3">
              <p className="text-sm font-semibold">Resumen de reasignación</p>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2" aria-label="Cambio de propietario">
                <div className="space-y-1"><p className="text-xs text-muted-foreground">De (actual)</p>{currentOwner ? <OwnerIdentity owner={currentOwner} /> : <p className="text-sm">Propietario sin perfil disponible</p>}</div>
                <div className="space-y-1"><p className="text-xs text-muted-foreground">A (nuevo)</p><OwnerIdentity owner={selectedOwner} /></div>
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${ids}-reason`}>Motivo de la reasignación</Label>
                <Textarea id={`${ids}-reason`} value={reason} maxLength={500} rows={3} disabled={disabled || busy}
                  className="min-h-24 text-base sm:text-sm" aria-describedby={`${ids}-reason-help`}
                  aria-invalid={reason.length > 0 && !isOwnershipReasonValid(reason)}
                  onChange={(event) => { resetAttempt(); setReason(event.target.value); }} />
                <p id={`${ids}-reason-help`} className="text-xs text-muted-foreground">Entre 5 y 500 caracteres sin espacios al inicio o al final ({reason.trim().length}/500). El motivo quedará en el historial.</p>
              </div>
              <p className="break-words text-sm [overflow-wrap:anywhere]">Motivo: {reason.trim() || "Pendiente de completar"}</p>
              <label htmlFor={`${ids}-confirmed`} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm">
                <input id={`${ids}-confirmed`} type="checkbox" checked={confirmed} disabled={!ready || disabled || busy || blockReason !== null}
                  className="mt-1 h-5 w-5 shrink-0" onChange={(event) => setConfirmed(event.target.checked)} />
                <span className="min-w-0 [overflow-wrap:anywhere]">Confirmo el cambio de {currentOwner ? ownerLabel(currentOwner) : "propietario actual"} a {ownerLabel(selectedOwner)} con el motivo indicado. No modifica tarifas ni saldos/liquidaciones anteriores.</span>
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button type="button" disabled={!allowConfirm} className="min-h-11 w-full whitespace-normal sm:w-auto" onClick={() => void handleConfirm()}>
                  {busy && <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 shrink-0 animate-spin" />}
                  {busy ? "Confirmando reasignación…" : "Confirmar reasignación"}
                </Button>
                <Button type="button" variant="outline" disabled={disabled || busy} className="min-h-11 w-full sm:w-auto" onClick={() => { resetAttempt(); setSelectedOwner(null); setReason(""); }}>Descartar selección</Button>
              </div>
            </div>
          )}
          <p className="text-xs text-muted-foreground">Guardar cambios no reasigna el propietario. La reasignación se confirma por separado y no guarda los demás campos del formulario.</p>
          {errorMessage && <p role="alert" className="break-words rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{errorMessage}</p>}
          {notice && <p role="status" aria-live="polite" className="break-words rounded-lg bg-primary/10 p-3 text-sm">{notice}</p>}
          {ownership.data && !ownership.isError && (
            <details className="min-w-0 rounded-lg border bg-background">
              <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium">Historial de propietarios ({ownership.data.history.length})</summary>
              <div className="space-y-3 border-t p-3">
                <p className="text-xs text-muted-foreground">Se conservan los cambios anteriores, su responsable, motivo y fecha efectiva.</p>
                {ownership.isFetching && <p role="status" className="text-sm text-muted-foreground">Actualizando historial…</p>}
                {ownership.data.history.length === 0 ? <p className="text-sm text-muted-foreground">Sin reasignaciones registradas.</p> : (
                  <ol className="space-y-3" aria-label="Historial de reasignaciones">
                    {ownership.data.history.map((entry) => (
                      <li key={entry.id} className="space-y-1 rounded-lg bg-muted/30 p-3 text-sm [overflow-wrap:anywhere]">
                        <p className="font-medium">{entry.previousOwnerName || "Propietario anterior sin nombre"} → {entry.newOwnerName || "Nuevo propietario sin nombre"}</p>
                        <p className="text-muted-foreground">Por: {entry.changedByName || "Administrador sin nombre"}</p>
                        <p>Motivo: {entry.reason}</p>
                        <p className="text-xs text-muted-foreground">Fecha efectiva: {ownershipDate(entry.effectiveAt)}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
