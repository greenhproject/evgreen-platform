import type { MerchantRole } from "@shared/merchant-rewards";
import { MERCHANT_API_BASE } from "@shared/merchant-rewards";

export const formatCop = (value: number) =>
  new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(value);
export const formatPoints = (value: number) =>
  new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(value);
export const formatDate = (value: number | null) =>
  value
    ? new Date(value).toLocaleString("es-CO", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
export function permissions(role: MerchantRole) {
  return {
    manage: role === "OWNER" || role === "MANAGER",
    cashier: ["OWNER", "MANAGER", "CASHIER"].includes(role),
    reverse: role === "OWNER" || role === "MANAGER",
    team: role === "OWNER",
    integration: role !== "CASHIER",
    integrationEdit: role === "OWNER" || role === "INTEGRATOR",
    activate: role === "OWNER",
  };
}
// Accept Colombian group separators and decimal comma; never silently round points/COP.
export function parseInteger(value: string, label = "Valor", min = 0): number {
  const cleaned = value.trim().replace(/\s/g, "");
  if (!cleaned) throw new Error(`${label}: ingresa un valor (puede ser 0).`);
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(cleaned)
      ? cleaned.replace(/\./g, "")
      : cleaned;
  const result = Number(normalized);
  if (!Number.isSafeInteger(result) || result < min)
    throw new Error(`${label}: usa un número entero mayor o igual a ${min}.`);
  return result;
}
export function localDateInput(timestamp: number | null) {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  return new Date(timestamp - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function dateTimestamp(value: string): number | null {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp))
    throw new Error("Revisa la fecha ingresada.");
  return timestamp;
}
export function docsUrl(file: string, apiUrl = "") {
  return `${apiUrl.replace(/\/+$/, "")}${MERCHANT_API_BASE}/docs/${file}`;
}
export type OrderAttempt = { payload: string; key: string };
export function stableOrderKey(
  attempts: Map<string, OrderAttempt>,
  reference: string,
  payload: unknown,
  makeKey = () => crypto.randomUUID()
): string {
  const serialized = JSON.stringify(payload);
  const previous = attempts.get(reference);
  if (previous && previous.payload !== serialized)
    throw new Error(
      "Este pedido ya tiene una solicitud. Restaura sus datos originales o usa una referencia nueva."
    );
  if (previous) return previous.key;
  const key = makeKey();
  attempts.set(reference, { payload: serialized, key });
  return key;
}
export function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "No pudimos completar la operación. Intenta de nuevo.";
}
export const merchantTabs = [
  "overview",
  "benefits",
  "cashier",
  "team",
  "integration",
  "settings",
] as const;
export type MerchantTab = (typeof merchantTabs)[number];
export function parsePortalQuery(search: string) {
  const params = new URLSearchParams(search);
  const tab = params.get("tab");
  const id = Number(params.get("merchant"));
  return {
    tab: merchantTabs.includes(tab as MerchantTab)
      ? (tab as MerchantTab)
      : ("overview" as MerchantTab),
    merchantId: Number.isSafeInteger(id) && id > 0 ? id : null,
  };
}
