export interface ChargerProfilePrefillInput {
  defaultPowerKw?: string | number | null;
  chargeType?: string | null;
  supportedConnectors?: unknown;
  ocppConfig?: unknown;
}

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return null; }
}

/** Los perfiles base no inventan conectores físicos ni heredan los de otra marca. */
export function resolveChargerProfilePrefill(profile: ChargerProfilePrefillInput) {
  const config = parseJson(profile.ocppConfig);
  const requiresConnectorSelection = Boolean(config && typeof config === "object"
    && !Array.isArray(config) && (config as Record<string, unknown>).requiresConnectorSelection === true);
  const connectors = parseJson(profile.supportedConnectors);
  const supportedConnectorTypes = requiresConnectorSelection ? [] : Array.isArray(connectors)
    ? connectors.filter((value): value is string => typeof value === "string" && value.length > 0) : [];
  const parsedPower = Number(profile.defaultPowerKw ?? 7);
  const powerKw = Number.isFinite(parsedPower) && parsedPower > 0 ? parsedPower : 7;
  return { requiresConnectorSelection, supportedConnectorTypes, powerKw };
}

/** Sólo un perfil AC explícito conserva su potencia al elegir un conector AC. */
export function resolveConnectorTypePower(
  profile: ChargerProfilePrefillInput | undefined,
  connectorType: string,
  fallbackPower: number,
) {
  if (profile?.chargeType !== "AC" || !["TYPE_1", "TYPE_2", "GBT_AC"].includes(connectorType)) {
    return fallbackPower;
  }
  const prefill = resolveChargerProfilePrefill(profile);
  return prefill.requiresConnectorSelection ? prefill.powerKw : fallbackPower;
}
