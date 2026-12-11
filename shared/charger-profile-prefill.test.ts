import { describe, expect, it } from "vitest";
import { resolveChargerProfilePrefill, resolveConnectorTypePower } from "./charger-profile-prefill";

describe("precarga de perfiles de cargador", () => {
  const livoltek = { defaultPowerKw: "7.30", supportedConnectors: [], ocppConfig: { requiresConnectorSelection: true, socMode: "manual_estimated" } };
  it("precarga LIVOLTEK AC de 7,3 kW sin crear enchufes no verificados", () => {
    expect(resolveChargerProfilePrefill(livoltek)).toEqual({ requiresConnectorSelection: true, supportedConnectorTypes: [], powerKw: 7.3 });
  });
  it("requiere limpiar los conectores de un perfil genérico seleccionado previamente", () => {
    const result = resolveChargerProfilePrefill({ ...livoltek, supportedConnectors: ["TYPE_1", "TYPE_2", "GBT_AC"] });
    expect(result.requiresConnectorSelection).toBe(true);
    expect(result.supportedConnectorTypes).toEqual([]);
  });
  it("acepta JSON de catálogo serializado sin perder los valores", () => {
    expect(resolveChargerProfilePrefill({ ...livoltek, supportedConnectors: "[]", ocppConfig: JSON.stringify(livoltek.ocppConfig) })).toEqual(resolveChargerProfilePrefill(livoltek));
  });
  it("conserva la precarga Wallbox y su potencia original", () => {
    expect(resolveChargerProfilePrefill({ defaultPowerKw: "7.40", supportedConnectors: '["TYPE_1","TYPE_2","GBT_AC"]', ocppConfig: null })).toEqual({ requiresConnectorSelection: false, supportedConnectorTypes: ["TYPE_1", "TYPE_2", "GBT_AC"], powerKw: 7.4 });
  });
  it("conserva una marca existente sin instrucciones de selección explícita", () => {
    expect(resolveChargerProfilePrefill({ defaultPowerKw: "22", supportedConnectors: [] }).requiresConnectorSelection).toBe(false);
  });
  it("no interpreta una cadena truthy como autorización para cambiar el perfil", () => {
    expect(resolveChargerProfilePrefill({ ocppConfig: { requiresConnectorSelection: "false" } }).requiresConnectorSelection).toBe(false);
  });
  it("tolera JSON incompleto sin romper el selector", () => {
    expect(resolveChargerProfilePrefill({ ocppConfig: "{", supportedConnectors: "[" }).supportedConnectorTypes).toEqual([]);
  });
  it("descarta entradas inválidas y mantiene un fallback de potencia seguro", () => {
    expect(resolveChargerProfilePrefill({ defaultPowerKw: "NaN", supportedConnectors: [null, 1, "", "TYPE_2"] })).toEqual({ requiresConnectorSelection: false, supportedConnectorTypes: ["TYPE_2"], powerKw: 7 });
  });
  it.each(["TYPE_1", "TYPE_2", "GBT_AC"])("conserva 7,3 kW al elegir %s para LIVOLTEK AC", (type) => {
    expect(resolveConnectorTypePower({ ...livoltek, chargeType: "AC" }, type, 22)).toBe(7.3);
  });
  it("no cambia los valores de selección anteriores de Wallbox", () => {
    expect(resolveConnectorTypePower({ defaultPowerKw: "7.40", chargeType: "AC", supportedConnectors: ["TYPE_2"] }, "TYPE_2", 22)).toBe(22);
  });
  it("no aplica la potencia AC a un conector DC", () => {
    expect(resolveConnectorTypePower({ ...livoltek, chargeType: "AC" }, "CCS_2", 150)).toBe(150);
  });
  it("no cambia una selección sin marca específica", () => {
    expect(resolveConnectorTypePower(undefined, "TYPE_2", 22)).toBe(22);
  });
  it("tolera configuración serializada al seleccionar el conector", () => {
    expect(resolveConnectorTypePower({ ...livoltek, chargeType: "AC", ocppConfig: JSON.stringify(livoltek.ocppConfig) }, "TYPE_2", 22)).toBe(7.3);
  });
});
