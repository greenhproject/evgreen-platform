import * as db from "../db";
import { resolveMeteredEnergySegments } from "../../shared/metered-energy-segments";

/** Read-only reconstruction. Never edits the raw meter, wallet or past invoices. */
export async function getMeteredBillingResolution(
  transaction: { id: number; evseId: number; meterStart: number | string | null; startTime: Date | string },
  additionalSamples: Array<{ timestamp: Date | string | number; energyKwh?: number | string | null }> = [],
) {
  const [storedSamples, evse] = await Promise.all([
    db.getMeterValuesByTransactionId(transaction.id),
    db.getEvseById(transaction.evseId),
  ]);
  const nominalPower = Number(evse?.powerKw);
  // Conservar todas las lecturas de este EVSE: en OCPP 2.0.1 el SoC puede
  // persistirse en su propia fila, mientras que el reconstruidor de energía
  // sólo debe recibir el registro de energía importada.
  const sessionSamples = storedSamples.filter(sample => sample.evseId === transaction.evseId);
  const samples = sessionSamples.filter(sample =>
    !sample.measurand || sample.measurand === "Energy.Active.Import.Register");
  const resolution = resolveMeteredEnergySegments({
    meterStartWh: transaction.meterStart,
    startTime: transaction.startTime,
    samples: [...samples, ...additionalSamples],
    // The registered EVSE supplies the physical plausibility bound.
    maxPowerKw: Number.isFinite(nominalPower) && nominalPower > 0 ? nominalPower : undefined,
  });
  return { ...resolution, samples, sessionSamples };
}
