import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

// Execute the actual handlers extracted from the component; no DOM or live API.
const source = readFileSync(new URL("./Stations.tsx", import.meta.url), "utf8");
const file = ts.createSourceFile("Stations.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const find = (name: string) => {
  let result: ts.VariableDeclaration | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === name) result = node;
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!result?.initializer) throw new Error(`Missing production handler: ${name}`);
  return result.initializer.getText(file);
};
const handler = (name: string, environment: Record<string, any>) => {
  const javascript = ts.transpileModule(`const extracted = ${find(name)};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(...Object.keys(environment), `${javascript}; return extracted;`)(...Object.values(environment));
};
const initial = { operatingHours: { monday: { open: "06:00", close: "22:00" } } };
const station = { id: 88, ownerId: 12, name: "Estación", address: "Dirección", city: "Bogotá", isActive: 1, isPublic: 1, siemReportingEnabled: 0 };

const load = (changes: Record<string, any> = {}) => {
  const environment = { setEditingStation: vi.fn(), setFormData: vi.fn(), initialFormData: initial, setImagePreview: vi.fn(), setImageFile: vi.fn(), setConnectors: vi.fn(), setShowEditDialog: vi.fn() };
  const input = { ...station, ...changes };
  handler("loadStationForEdit", environment)(input);
  expect(environment.setEditingStation).toHaveBeenCalledWith(input);
  expect(environment.setShowEditDialog).toHaveBeenCalledWith(true);
  return environment.setFormData.mock.calls[0][0];
};

describe("Guardar edición de estación: indicadores booleanos", () => {
  it.each([[1,1,true,true],[0,0,false,false],[0,1,false,true],[1,0,true,false],[true,false,true,false],[undefined,null,true,true]])("carga isActive=%s/isPublic=%s sin conservar números", (active, publicFlag, expectedActive, expectedPublic) => {
    const form = load({ isActive: active, isPublic: publicFlag });
    expect(form.isActive).toBe(expectedActive);
    expect(form.isPublic).toBe(expectedPublic);
    expect(form.siemReportingEnabled).toBe(false);
  });
  it.each([[1,1,1],[0,0,0],[false,true,false]])("el handler real envía sólo booleanos aunque el estado conserve %s/%s/%s", async (active, publicFlag, siem) => {
    const form = { ...load(), isActive: active, isPublic: publicFlag, siemReportingEnabled: siem };
    const mutateAsync = vi.fn().mockResolvedValue({ success: true });
    const environment = { ownershipBusyRef: { current: false }, updateStationMutation: { isPending: false, mutateAsync }, editingStation: station, formData: form, toast: { error: vi.fn(), success: vi.fn() }, imageFile: null, connectors: [], createEvseMutation: { mutateAsync: vi.fn() } };
    await handler("handleUpdateStation", environment)();
    const input = mutateAsync.mock.calls[0][0];
    expect(input).toMatchObject({ id: 88, data: { name: "Estación", address: "Dirección", city: "Bogotá", isActive: Boolean(active), isPublic: Boolean(publicFlag), siemReportingEnabled: Boolean(siem), operatingHours: initial.operatingHours } });
    expect(input.data).not.toHaveProperty("ownerId");
    expect(environment.createEvseMutation.mutateAsync).not.toHaveBeenCalled();
  });
  it("la corrección conserva horarios, tarifas en cero y el bloqueo de reasignación", async () => {
    const operatingHours = { monday: { open: "00:00", close: "23:59", closed: false } };
    const form = load({ operatingHours, parkingRatePerMinute: 0, occupancyRatePerMinute: 0 });
    expect(form.operatingHours).toEqual(operatingHours);
    expect(form.parkingRatePerMinute).toBe("0");
    expect(form.occupancyRatePerMinute).toBe("0");
    const mutateAsync = vi.fn();
    await handler("handleUpdateStation", { ownershipBusyRef: { current: true }, updateStationMutation: { isPending: false, mutateAsync } })();
    expect(mutateAsync).not.toHaveBeenCalled();
  });
});
