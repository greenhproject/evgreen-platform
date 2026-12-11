import { resolveMeteredEnergySegments } from "../../shared/metered-energy-segments";
import { formatStationDate, parseUtcTimestamp, stationLocalDateTimeToUtc } from "../../shared/station-timezone";

type Numeric = number | string | null | undefined;
export type NocEnergySample = { timestamp: Date | string | number; energyKwh?: Numeric };
export type NocEnergyTransaction = {
  id: number; status: string; startTime: Date | string; endTime?: Date | string | null;
  meterStart: Numeric; kwhConsumed: Numeric;
};
export type NocLiveEnergy = { currentKwh: number; lastMeterSampleAt?: Date | null; lastMeterUpdate?: Date | null };

function energy(value: Numeric): number | null {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : null;
}
const round = (value: number) => Math.round(Math.max(0, value) * 10_000) / 10_000;

/** La red colombiana usa días Bogotá, independientemente de la zona de Node. */
export function getNocEnergyWindows(now: Date) {
  const date = formatStationDate(now, "America/Bogota");
  return {
    today: stationLocalDateTimeToUtc(date, "00:00", "America/Bogota"),
    month: stationLocalDateTimeToUtc(`${date.slice(0, 7)}-01`, "00:00", "America/Bogota"),
    week: new Date(now.getTime() - 7 * 86_400_000),
  };
}

/** Siempre reutiliza el resolver central Wh→kWh/resets/saltos. Nunca integra kW ni SOC. */
export function resolveNocSessionEnergy(
  transaction: NocEnergyTransaction,
  samples: NocEnergySample[],
  maxPowerKw: number | undefined,
  live?: NocLiveEnergy,
  until: Date = new Date(),
): { kwh: number | null; source: "meter" | "live" | "persisted" | "unavailable" } {
  const measured = resolveMeteredEnergySegments({
    meterStartWh: transaction.meterStart, startTime: transaction.startTime, maxPowerKw,
    samples: samples.filter(s => parseUtcTimestamp(s.timestamp).getTime() <= until.getTime()),
  });
  if (measured.kwh !== null) return { kwh: measured.kwh, source: "meter" };
  const liveAt = live?.lastMeterSampleAt ?? live?.lastMeterUpdate;
  const liveKwh = energy(live?.currentKwh);
  if (liveAt && parseUtcTimestamp(liveAt).getTime() <= until.getTime() && liveKwh !== null) {
    return { kwh: liveKwh, source: "live" };
  }
  const persisted = energy(transaction.kwhConsumed);
  if (persisted !== null && (persisted > 0 || transaction.status === "COMPLETED")) {
    return { kwh: persisted, source: "persisted" };
  }
  return { kwh: null, source: "unavailable" };
}

/**
 * Los incrementos observados se asignan por fecha de lectura. No se interpola
 * potencia en medianoche ni se atribuye toda una sesión previa al día actual.
 * Para una sesión finalizada íntegra dentro de la ventana se conserva el total
 * registrado; los cruces usan sólo el medidor. La lista se deduplica por ID.
 */
export function sumNocPeriodEnergy(input: {
  transactions: NocEnergyTransaction[]; samples: Map<number, NocEnergySample[]>;
  powers: Map<number, number>; live: Map<number, NocLiveEnergy>;
  from: Date; until: Date;
}): { kwh: number; pendingSessions: number } {
  let total = 0;
  let pendingSessions = 0;
  const unique = new Map<number, NocEnergyTransaction>();
  for (const tx of input.transactions) {
    // Una fila finalizada gana frente a una copia activa del mismo ID.
    if (unique.get(tx.id)?.status !== "COMPLETED") unique.set(tx.id, tx);
  }
  for (const tx of unique.values()) {
    if (!["IN_PROGRESS", "COMPLETED"].includes(tx.status)) continue;
    const start = parseUtcTimestamp(tx.startTime).getTime();
    const end = tx.endTime ? parseUtcTimestamp(tx.endTime).getTime() : input.until.getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > input.until.getTime() || end < input.from.getTime()) continue;
    const persisted = energy(tx.kwhConsumed);
    if (tx.status === "COMPLETED" && start >= input.from.getTime() && end <= input.until.getTime() && persisted !== null) {
      total += persisted;
      continue;
    }
    const samples = input.samples.get(tx.id) ?? [];
    const current = resolveNocSessionEnergy(tx, samples, input.powers.get(tx.id), input.live.get(tx.id), input.until);
    if (start >= input.from.getTime()) {
      if (current.kwh === null) pendingSessions++;
      else total += current.kwh;
      continue;
    }
    // Para cruces no basta un total acumulado: hacen falta muestras temporales.
    const observed = resolveMeteredEnergySegments({ meterStartWh: tx.meterStart, startTime: tx.startTime,
      maxPowerKw: input.powers.get(tx.id), samples: samples.filter(s => parseUtcTimestamp(s.timestamp).getTime() <= input.until.getTime()) });
    const before = resolveMeteredEnergySegments({ meterStartWh: tx.meterStart, startTime: tx.startTime,
      maxPowerKw: input.powers.get(tx.id), samples: samples.filter(s => parseUtcTimestamp(s.timestamp).getTime() < input.from.getTime()) });
    if (observed.kwh === null) { pendingSessions++; continue; }
    if (before.kwh === null) {
      // Sin referencia anterior al corte, omite el intervalo que atraviesa el
      // límite. Cuenta únicamente incrementos completamente observados dentro.
      const byTimestamp = new Map<number, NocEnergySample | null>();
      for (const sample of samples) {
        const timestamp = parseUtcTimestamp(sample.timestamp).getTime();
        const value = energy(sample.energyKwh);
        if (!Number.isFinite(timestamp) || value === null || timestamp < input.from.getTime()
          || timestamp > input.until.getTime()) continue;
        if (!byTimestamp.has(timestamp)) byTimestamp.set(timestamp, sample);
        else if (energy(byTimestamp.get(timestamp)?.energyKwh) !== value) byTimestamp.set(timestamp, null);
      }
      // Un timestamp con dos registros distintos no puede ser el ancla.
      const firstInside = Array.from(byTimestamp.entries()).filter((entry): entry is [number, NocEnergySample] => entry[1] !== null)
        .sort((a, b) => a[0] - b[0])[0]?.[1];
      const anchor = firstInside && resolveMeteredEnergySegments({ meterStartWh: tx.meterStart, startTime: tx.startTime,
        maxPowerKw: input.powers.get(tx.id), samples: samples.filter(s => parseUtcTimestamp(s.timestamp).getTime() <= parseUtcTimestamp(firstInside.timestamp).getTime()) });
      if (!anchor || anchor.kwh === null) pendingSessions++;
      else { total += Math.max(0, observed.kwh - anchor.kwh); pendingSessions++; }
    } else total += Math.max(0, observed.kwh - before.kwh);
  }
  return { kwh: round(total), pendingSessions };
}

/** Escoge la muestra más reciente, incluido cero real; nunca usa potencia nominal. */
export function resolveNocSessionPower(
  live: { currentPower: number; lastMeterSampleAt?: Date | null; lastMeterUpdate?: Date | null } | undefined,
  stored: { currentPower: number; lastMeterUpdate: Date | null } | undefined,
  now: Date,
): number | null {
  const candidates = [
    { power: live?.currentPower, timestamp: live?.lastMeterSampleAt ?? live?.lastMeterUpdate },
    { power: stored?.currentPower, timestamp: stored?.lastMeterUpdate },
  ].flatMap(candidate => {
    if (!candidate.timestamp) return [];
    const timestamp = parseUtcTimestamp(candidate.timestamp).getTime();
    const value = energy(candidate.power);
    if (value === null || !Number.isFinite(timestamp) || timestamp > now.getTime()
      || now.getTime() - timestamp > 180_000) return [];
    return [{ value, timestamp }];
  }).sort((a, b) => b.timestamp - a.timestamp);
  return candidates[0]?.value ?? null;
}
