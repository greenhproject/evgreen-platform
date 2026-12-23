import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ts from "typescript";

const mocks = vi.hoisted(() => ({
  auth: { data: { role: "admin" } as { role: string } | null, isPending: false, isError: false },
  ownership: {
    data: undefined as any,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  },
  owners: { data: [] as any[], isFetching: false, isError: false, refetch: vi.fn() },
  authQuery: vi.fn(),
  getQuery: vi.fn(),
  searchQuery: vi.fn(),
  mutateAsync: vi.fn(),
  pending: false,
  invalidate: vi.fn(),
}));

vi.mock("@/lib/trpc", () => ({
  trpc: {
    auth: { me: { useQuery: (input: unknown, options: unknown) => { mocks.authQuery(input, options); return mocks.auth; } } },
    stations: { ownership: {
      get: { useQuery: (input: unknown, options: unknown) => { mocks.getQuery(input, options); return mocks.ownership; } },
      searchOwners: { useQuery: (input: unknown, options: unknown) => { mocks.searchQuery(input, options); return mocks.owners; } },
      reassign: { useMutation: () => ({ isPending: mocks.pending, mutateAsync: mocks.mutateAsync }) },
    } },
    useUtils: () => ({
      stations: { ownership: { get: { invalidate: mocks.invalidate } }, listAll: { invalidate: mocks.invalidate }, listOwned: { invalidate: mocks.invalidate } },
      investorStats: { getStats: { invalidate: mocks.invalidate } },
      dashboard: { investorMetrics: { invalidate: mocks.invalidate } },
    }),
  },
}));

import {
  canConfirmOwnership,
  getOwnershipAttempt,
  isOwnershipReasonValid,
  normalizeOwnerSearch,
  OWNER_SEARCH_DELAY_MS,
  ownershipSafeError,
  StationOwnershipPanel,
} from "./StationOwnershipPanel";

const originalOwner = { id: 12, name: "María & Asociados", email: "maria@propietarios.example", companyName: "Energía Centro Comercial", role: "investor" };
const otherOwner = { id: 25, name: "Ana Nueva", email: "ana@propietarios.example", companyName: "Empresa Nueva", role: "admin" };
const history = [{ id: 1, previousOwnerId: 2, newOwnerId: 12, previousOwnerName: "Luis Anterior", newOwnerName: "María & Asociados", changedBy: 8, changedByName: "Admin Responsable", reason: "Corrección documentada <segura>", effectiveAt: "2026-12-22T10:00:00.000Z" }];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { data: { role: "admin" }, isPending: false, isError: false };
  mocks.ownership.data = { stationId: 6, owner: originalOwner, ownerId: 12, organizationId: 3, history, blockReason: null };
  mocks.ownership.isFetching = false;
  mocks.ownership.isError = false;
  mocks.owners.data = [otherOwner];
  mocks.owners.isFetching = false;
  mocks.owners.isError = false;
  mocks.pending = false;
});

function renderPanel(disabled = false) {
  return renderToStaticMarkup(<StationOwnershipPanel stationId={6} ownerId={12} disabled={disabled} onReassigned={vi.fn()} onBusyChange={vi.fn()} />);
}

describe("StationOwnershipPanel — contrato SSR sin navegador", () => {
  it("consulta propietario canónico sólo para admin; no precarga usuarios ni busca sin query", () => {
    const html = renderPanel();
    expect(mocks.authQuery).toHaveBeenCalledWith(undefined, expect.objectContaining({ retry: false, refetchOnWindowFocus: false }));
    expect(mocks.getQuery).toHaveBeenCalledWith({ stationId: 6 }, expect.objectContaining({ enabled: true, retry: false }));
    expect(mocks.searchQuery).toHaveBeenCalledWith({ stationId: 6, query: "" }, expect.objectContaining({ enabled: false, retry: false }));
    expect(html).toContain("María &amp; Asociados");
    expect(html).toContain(originalOwner.email);
    expect(html).toContain(originalOwner.companyName);
    expect(html).toContain("Inversionista");
    expect(html).not.toContain('type="number"');
    expect(html).not.toContain("Propietario actual (ID)");
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it.each(["investor", "technician", "staff", "engineer", "host", "user"])("rol %s ve sólo ID read-only, nunca perfiles ni historial cacheados", (role) => {
    mocks.auth.data = { role };
    const html = renderPanel();
    expect(mocks.getQuery).toHaveBeenCalledWith({ stationId: 6 }, expect.objectContaining({ enabled: false }));
    expect(mocks.searchQuery).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ enabled: false }));
    expect(html).toContain("Sólo administradores");
    expect(html).toMatch(/readonly=""/i);
    expect(html).toContain('value="12"');
    expect(html).not.toContain(originalOwner.email);
    expect(html).not.toContain("Admin Responsable");
    expect(html).not.toContain("Buscar nuevo propietario");
    expect(html).not.toContain("Historial de propietarios");
  });

  it("sesión cargando o inválida no habilita rutas administrativas", () => {
    mocks.auth.data = null;
    mocks.auth.isPending = true;
    expect(renderPanel()).toContain("Verificando permisos");
    expect(mocks.getQuery).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ enabled: false }));
    mocks.auth.isPending = false;
    mocks.auth.data = { role: "admin" };
    mocks.auth.isError = true;
    expect(renderPanel()).toContain("Sólo administradores");
    expect(mocks.getQuery).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ enabled: false }));
  });

  it("historial inline conserva nombres, responsable, motivo escapado y fecha", () => {
    const html = renderPanel();
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
    expect(html).toContain("Historial de propietarios (1)");
    expect(html).toContain("Luis Anterior");
    expect(html).toContain("Admin Responsable");
    expect(html).toContain("Corrección documentada &lt;segura&gt;");
    expect(html).toContain("Fecha efectiva:");
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("position:fixed");
  });

  it("distingue alcance y guardado independiente sin prometer transferencia de saldos", () => {
    const html = renderPanel();
    for (const text of ["administrador / inversionista", "dueño del predio", "tenant (organización)", "participaciones", "No cambia las tarifas", "liquidaciones anteriores", "El historial se conserva", "Guardar cambios no reasigna", "no guarda los demás campos"]) {
      expect(html).toContain(text);
    }
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it("blockReason se muestra escapado sin aplicar la mutación", () => {
    mocks.ownership.data.blockReason = "Estación con operación <activa>";
    const html = renderPanel();
    expect(html).toContain("Reasignación bloqueada: Estación con operación &lt;activa&gt;");
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it("no expone datos cacheados al fallar get; permite reintentar y bloquea búsqueda", () => {
    mocks.ownership.isError = true;
    const html = renderPanel();
    expect(html).toContain("No se pudo consultar el propietario");
    expect(html).toContain("Reintentar consulta");
    expect(html).not.toContain(originalOwner.email);
    expect(html).not.toContain("Historial de propietarios");
    expect(mocks.searchQuery).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ enabled: false }));
  });

  it("carga, perfil ausente e historial vacío tienen estados claros", () => {
    mocks.ownership.data = undefined;
    expect(renderPanel()).toContain("Cargando propietario");
    mocks.ownership.data = { stationId: 6, owner: null, ownerId: 12, organizationId: 3, history: [], blockReason: null };
    const html = renderPanel();
    expect(html).toContain("Propietario sin información de perfil disponible");
    expect(html).toContain("Sin reasignaciones registradas");
  });

  it("disabled y mutation pending mantienen búsqueda deshabilitada con tamaño táctil declarado", () => {
    for (const disabled of [true, false]) {
      mocks.pending = !disabled;
      const html = renderPanel(disabled);
      const search = html.match(/<input[^>]*placeholder="Escribe al menos 2 caracteres"[^>]*>/)?.[0];
      expect(search).toContain('disabled=""');
      expect(search).toContain("min-h-11");
      expect(search).toContain("text-base");
      expect(search).toContain("aria-controls=");
      expect(html).toContain("[overflow-wrap:anywhere]");
      expect(mocks.mutateAsync).not.toHaveBeenCalled();
    }
  });
});

describe("Validación de búsqueda y confirmación", () => {
  it("busca sólo desde dos caracteres con debounce de 250 ms", () => {
    expect(OWNER_SEARCH_DELAY_MS).toBe(250);
    expect(normalizeOwnerSearch("  ")).toBe("");
    expect(normalizeOwnerSearch(" a ")).toBe("");
    expect(normalizeOwnerSearch(" an ")).toBe("an");
    expect(normalizeOwnerSearch(" Empresa solar ")).toBe("Empresa solar");
  });

  it.each([
    ["", false], ["     ", false], [" abcd ", false], [" abcde ", true], ["a".repeat(500), true], ["a".repeat(501), false],
  ])("valida motivo trim de 5 a 500 caracteres", (reason, valid) => {
    expect(isOwnershipReasonValid(reason as string)).toBe(valid);
  });

  const valid = { isAdmin: true, ready: true, busy: false, disabled: false, blockReason: null, currentOwnerId: 12, newOwnerId: 25, reason: "Corrección de propietario", confirmed: true };
  it("requiere todos los permisos/condiciones, objetivo distinto, motivo y checkbox", () => {
    expect(canConfirmOwnership(valid)).toBe(true);
    for (const change of [
      { isAdmin: false }, { ready: false }, { busy: true }, { disabled: true }, { blockReason: "Bloqueada" },
      { blockReason: "" }, { newOwnerId: null }, { newOwnerId: 12 }, { reason: "corto".slice(0, 4) },
      { reason: "a".repeat(501) }, { confirmed: false },
    ]) expect(canConfirmOwnership({ ...valid, ...change })).toBe(false);
  });
});

describe("Idempotencia por intento y mensajes seguros", () => {
  const input = { stationId: 6, expectedOwnerId: 12, newOwnerId: 25, reason: "  Corrección documentada  " };
  it("conserva UUID estable para reintentos y normaliza el motivo enviado", () => {
    const createId = vi.fn(() => "00000000-0000-4000-8000-000000000001");
    const first = getOwnershipAttempt(null, input, createId);
    expect(getOwnershipAttempt(first, input, createId)).toBe(first);
    expect(getOwnershipAttempt(first, { ...input, reason: input.reason.trim() }, createId)).toBe(first);
    expect(createId).toHaveBeenCalledTimes(1);
  });

  it.each([
    { stationId: 9 }, { expectedOwnerId: 15 }, { newOwnerId: 30 }, { reason: "Otro motivo documentado" },
  ])("un cambio de contexto, objetivo o motivo obtiene otro UUID", (change) => {
    const createId = vi.fn().mockReturnValueOnce("primero").mockReturnValueOnce("nuevo");
    const first = getOwnershipAttempt(null, input, createId);
    const next = getOwnershipAttempt(first, { ...input, ...change }, createId);
    expect(next.requestId).toBe("nuevo");
    expect(next).not.toBe(first);
    expect(createId).toHaveBeenCalledTimes(2);
  });

  it.each(["CONFLICT", "FORBIDDEN", "UNAUTHORIZED", "NOT_FOUND", "BAD_REQUEST", "INTERNAL_SERVER_ERROR", undefined])("oculta detalles técnicos para %s", (code) => {
    const safe = ownershipSafeError({ message: "SQL password=secret bank_account=123", data: { code } });
    expect(safe).not.toMatch(/SQL|password|secret|bank_account|123/);
    expect(safe.length).toBeGreaterThan(20);
  });

  it("errores sin estructura conservan selección y motivo y permiten reintentar", () => {
    expect(ownershipSafeError(null)).toContain("Se conservaron");
    expect(ownershipSafeError(new Error("stack privado"))).toContain("puedes reintentar");
  });
});

// Contratos de fuente, no pruebas de interacción real: el padre valida navegador.
const panelSource = readFileSync(new URL("./StationOwnershipPanel.tsx", import.meta.url), "utf8");
const stationsSource = readFileSync(new URL("../pages/admin/Stations.tsx", import.meta.url), "utf8");
const panelFile = ts.createSourceFile("StationOwnershipPanel.tsx", panelSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const stationsFile = ts.createSourceFile("Stations.tsx", stationsSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

function descendants(node: ts.Node): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (child: ts.Node) => { nodes.push(child); ts.forEachChild(child, visit); };
  ts.forEachChild(node, visit);
  return nodes;
}
function declaration(file: ts.SourceFile, name: string) {
  return descendants(file).find((node): node is ts.VariableDeclaration => ts.isVariableDeclaration(node) && node.name.getText(file) === name)?.initializer?.getText(file) ?? "";
}

describe("Integración limitada de fuente", () => {
  it("panel y Stations mantienen sintaxis TSX válida", () => {
    for (const file of [panelFile, stationsFile]) expect((file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics).toHaveLength(0);
  });

  it("sólo el botón explícito invoca reassign y usa UUID persistente, expectedOwnerId y confirmed:true", () => {
    expect(panelSource.match(/mutation\.mutateAsync\(/g)).toHaveLength(1);
    const handler = declaration(panelFile, "handleConfirm");
    expect(handler).toContain("!allowConfirm");
    expect(handler).toContain("inFlightRef.current");
    expect(handler).toContain("getOwnershipAttempt(attemptRef.current, input)");
    expect(handler).toContain("expectedOwnerId: currentOwnerId");
    expect(handler).toContain("reason: reason.trim()");
    expect(handler).toContain("requestId: attemptRef.current.requestId, confirmed: true");
    expect(panelSource).toContain("crypto.randomUUID()");
    expect(panelSource).toContain('onClick={() => void handleConfirm()}');
    expect(panelSource).toContain('if (event.key === "Enter") event.preventDefault()');
  });

  it("error normal conserva objetivo, motivo y UUID; éxito limpia e invalida APIs existentes", () => {
    const handler = declaration(panelFile, "handleConfirm");
    const failure = handler.slice(handler.indexOf("} catch (error)"), handler.indexOf("} finally"));
    expect(failure).toContain("ownershipSafeError(error)");
    expect(failure).not.toContain("setSelectedOwner(null)");
    expect(failure).not.toContain('setReason("")');
    expect(failure).not.toContain("attemptRef.current = null");
    expect(failure).toContain("ownership.refetch()");
    for (const text of ["onReassigned(result.ownerId)", "setSelectedOwner(null)", 'setReason("")', "utils.stations.ownership.get.invalidate({ stationId })", "utils.stations.listAll.invalidate()", "utils.stations.listOwned.invalidate", "utils.investorStats.getStats.invalidate", "utils.dashboard.investorMetrics.invalidate"]) expect(handler).toContain(text);
    expect(handler).toContain('refetchType: "none"');
    expect(panelSource).toContain("setTimeout(() => setDebouncedQuery(normalizeOwnerSearch(query)), OWNER_SEARCH_DELAY_MS)");
    expect(panelSource).toContain("return () => clearTimeout(timeout)");
    expect(panelSource).toContain("normalizedQuery === debouncedQuery");
    expect(panelSource).toContain("owners.data.slice(0, 15)");
    expect(panelSource).not.toMatch(/users\.|bankAccount|banking|Dialog|Popover|SelectContent/);
  });

  it("edición incluye panel sin ownerId manual duplicado, creación conserva el campo y payload", () => {
    expect(stationsSource).toContain("isEdit && editingStation ? (");
    expect(stationsSource.match(/<StationOwnershipPanel\b/g)).toHaveLength(1);
    expect(stationsSource).toContain("disabled={updateStationMutation.isPending}");
    expect(stationsSource).toContain("onBusyChange={handleOwnershipBusyChange}");
    expect(stationsSource).toContain("ownerId: ownerId.toString()");
    expect(stationsSource).toContain("previous ? { ...previous, ownerId } : previous");
    expect(stationsSource.match(/<Label>Propietario \(ID\)<\/Label>/g)).toHaveLength(1);
    const creation = declaration(stationsFile, "handleCreateStation");
    expect(creation).toContain("ownerId: formData.ownerId ? parseInt(formData.ownerId) : 1");
    const update = declaration(stationsFile, "handleUpdateStation");
    expect(update).not.toMatch(/reassign|newOwnerId|expectedOwnerId|ownerId:/);
    expect(update).toContain("ownershipBusyRef.current || updateStationMutation.isPending");
    expect(update).toContain("siemReportingEnabled: Boolean(formData.siemReportingEnabled)");
    expect(update).toContain("isActive: Boolean(formData.isActive)");
    expect(update).toContain("isPublic: Boolean(formData.isPublic)");
    expect(update).toContain("hostUserId: formData.hostUserId ? parseInt(formData.hostUserId) : undefined");
  });

  it("preserva wrapper responsive y bloquea cierre, Cancelar y Guardar durante reasignación", () => {
    expect(stationsSource.match(/<StationFormDialogContent\b/g)).toHaveLength(2);
    expect(stationsSource).toContain("if (!open && (ownershipBusyRef.current || isOwnershipBusy || updateStationMutation.isPending)) return");
    expect(stationsSource).toContain("disableClose={isOwnershipBusy || updateStationMutation.isPending}");
    expect(stationsSource).not.toContain("closeButton.disabled");
    const edit = stationsSource.slice(stationsSource.indexOf("{/* Diálogo de Editar */}"), stationsSource.indexOf("{/* Estadísticas -"));
    expect(edit.match(/disabled={isOwnershipBusy \|\| updateStationMutation\.isPending}/g)).toHaveLength(2);
    expect(edit).toContain("renderStationForm(true)");
    expect(edit).toContain("aria-busy={isOwnershipBusy}");
    expect(edit).not.toContain("<DialogContent");
  });
});
