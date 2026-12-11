import { resolveChargingTelemetryFreshness, type ChargingTelemetryStatus } from "./charging-telemetry";

export type FactoresImpactoCarga = {
  pais: string;
  factorRedKgCo2ePorKwh: number;
  anioFactorRed: number;
  fuenteRed: string;
  consumoElectricoKwhPor100Km: number;
  consumoGasolinaLitrosPor100Km: number;
  factorGasolinaKgCo2PorLitro: number;
  fuenteGasolina: string;
};

/** Supuestos de referencia, NO consumos medidos del vehículo del usuario.
 * El consumo eléctrico se define en el punto de carga (incluye pérdidas).
 * tCO2e/MWh equivale numéricamente a kgCO2e/kWh; no aplicar otro factor 1000.
 */
export const FACTORES_IMPACTO_CARGA: Readonly<FactoresImpactoCarga> = {
  pais: "Colombia",
  factorRedKgCo2ePorKwh: 0.22,
  anioFactorRed: 2024,
  fuenteRed: "https://docs.upme.gov.co/Normatividad/085_2026.pdf",
  consumoElectricoKwhPor100Km: 20,
  consumoGasolinaLitrosPor100Km: 6,
  factorGasolinaKgCo2PorLitro: 8.887 / 3.785411784,
  fuenteGasolina: "https://www.epa.gov/greenvehicles/greenhouse-gas-emissions-typical-passenger-vehicle",
};

function numeroNoNegativo(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= 0;
}

export function esSocValido(valor: unknown): valor is number {
  return numeroNoNegativo(valor) && valor <= 100;
}

/** Buscar una muestra real de SoC; una lectura posterior sin SoC no rejuvenece la anterior. */
export function obtenerUltimoSocMedido(
  muestras: ReadonlyArray<{ timestamp: Date | string | number; soc?: number | null }>,
  inicioSesion: Date | string | number,
  ahora = Date.now(),
): { soc: number | null; fecha: number | null } {
  const inicio = new Date(inicioSesion).getTime();
  let resultado: { soc: number | null; fecha: number | null } = { soc: null, fecha: null };
  if (!Number.isFinite(inicio)) return resultado;
  for (const muestra of muestras) {
    const fecha = new Date(muestra.timestamp).getTime();
    if (!esSocValido(muestra.soc) || !Number.isFinite(fecha)
      || fecha < inicio || fecha > ahora + 30_000) continue;
    if (resultado.fecha === null || fecha > resultado.fecha) {
      resultado = { soc: muestra.soc, fecha };
    }
  }
  return resultado;
}

/** Se decide por capacidad y frescura de datos, no por la etiqueta AC/DC. */
export function obtenerIndicadorCarga(entrada: {
  socMedido?: number | null;
  fechaSoc?: Date | string | number | null;
  energiaSesionKwh: number | null | undefined;
  tieneEnergiaMedida: boolean;
  telemetria: ChargingTelemetryStatus;
  simulacion?: boolean;
  ahora?: number;
}): { modo: "soc" | "energia"; valor: number | null; energiaKwh: number | null; lecturaAnterior: boolean } {
  const energiaKwh = (entrada.tieneEnergiaMedida || entrada.simulacion === true)
    && numeroNoNegativo(entrada.energiaSesionKwh) ? entrada.energiaSesionKwh : null;
  const ahora = entrada.ahora ?? Date.now();
  const fecha = entrada.fechaSoc == null ? Number.NaN : new Date(entrada.fechaSoc).getTime();
  const socVigente = !entrada.simulacion && entrada.telemetria === "live"
    && esSocValido(entrada.socMedido) && Number.isFinite(fecha) && fecha <= ahora + 30_000
    && resolveChargingTelemetryFreshness({ sampleAt: fecha, now: ahora }).isFresh;
  return {
    modo: socVigente ? "soc" : "energia",
    valor: socVigente ? entrada.socMedido! : energiaKwh,
    energiaKwh,
    lecturaAnterior: !entrada.simulacion && entrada.telemetria !== "live" && energiaKwh !== null,
  };
}

/** Comparación operativa orientativa, no crédito de carbono ni análisis de ciclo de vida.
 * Se conserva el signo: si la electricidad supera la referencia NO se anuncia ahorro.
 */
export function estimarImpactoCarga(energiaKwh: number | null, factores: FactoresImpactoCarga | null) {
  if (!numeroNoNegativo(energiaKwh) || !factores
    || !numeroNoNegativo(factores.factorRedKgCo2ePorKwh)
    || !numeroNoNegativo(factores.consumoElectricoKwhPor100Km) || factores.consumoElectricoKwhPor100Km === 0
    || !numeroNoNegativo(factores.consumoGasolinaLitrosPor100Km) || factores.consumoGasolinaLitrosPor100Km === 0
    || !numeroNoNegativo(factores.factorGasolinaKgCo2PorLitro) || factores.factorGasolinaKgCo2PorLitro === 0) return null;
  const distanciaReferenciaKm = energiaKwh * 100 / factores.consumoElectricoKwhPor100Km;
  const emisionesGasolinaKg = distanciaReferenciaKm * factores.consumoGasolinaLitrosPor100Km / 100
    * factores.factorGasolinaKgCo2PorLitro;
  const emisionesElectricidadKg = energiaKwh * factores.factorRedKgCo2ePorKwh;
  return {
    distanciaReferenciaKm,
    emisionesGasolinaKg,
    emisionesElectricidadKg,
    reduccionEstimadaKg: emisionesGasolinaKg - emisionesElectricidadKg,
  };
}
