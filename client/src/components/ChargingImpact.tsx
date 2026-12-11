import { Leaf, Info, ExternalLink } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { estimarImpactoCarga, type FactoresImpactoCarga } from "@shared/charging-session-display";

const formato = (valor: number, decimales = 2) => valor.toLocaleString("es-CO", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
function fuenteSegura(url: string): string | undefined {
  try { const parsed = new URL(url); return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : undefined; }
  catch { return undefined; }
}

export function ChargingImpact({ energiaKwh, lecturaAnterior = false, simulacion = false }: {
  energiaKwh: number | null;
  lecturaAnterior?: boolean;
  simulacion?: boolean;
}) {
  // Una consulta cacheada, no una llamada nueva cada 3 s de polling del medidor.
  const { data, isLoading, isError } = trpc.carbon.getChargingImpactFactors.useQuery(undefined, {
    staleTime: 5 * 60 * 1000,
    refetchInterval: false,
    retry: 1,
  });
  const factores = (data ?? null) as FactoresImpactoCarga | null;
  const impacto = estimarImpactoCarga(energiaKwh, factores);
  const reduccion = impacto?.reduccionEstimadaKg ?? 0;
  const titulo = simulacion ? "Impacto ambiental simulado" : "Tu aporte ambiental";
  const valor = impacto === null
    ? energiaKwh === null ? "Esperando energía medida" : isLoading ? "Preparando estimación" : "Estimación no disponible"
    : reduccion > 0
      ? `≈ ${formato(reduccion)} kg CO₂e evitados`
      : reduccion < 0
        ? `≈ ${formato(Math.abs(reduccion))} kg CO₂e adicionales`
        : "Sin reducción estimada todavía";

  return (
    <section className="mx-4 mt-4 rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 to-teal-500/5 p-4" aria-label={titulo} data-testid="charging-impact">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-emerald-500/10 p-2.5 text-emerald-700 dark:text-emerald-400"><Leaf className="h-5 w-5" aria-hidden="true" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">{titulo}</p>
          <p className="mt-1 text-base font-bold text-foreground tabular-nums">{valor}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            {lecturaAnterior ? "Según la última lectura recibida · " : ""}
            Estimación frente a un vehículo de gasolina de referencia.
          </p>
          {isError && <p className="mt-1 text-[11px] text-muted-foreground">No fue posible consultar los factores. La carga y el cobro no se ven afectados.</p>}
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-emerald-700 dark:text-emerald-400" aria-label="Ver metodología de la estimación ambiental">
              <Info className="h-4 w-4" />
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Cómo estimamos tu impacto</DialogTitle>
              <DialogDescription>Comparación orientativa de emisiones operativas. No es una medición del vehículo ni un bono de carbono.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
              <p>Usamos únicamente los kWh medidos de esta sesión, no el contador histórico del cargador ni el porcentaje manual de la batería.{simulacion ? " En esta vista los kWh son simulados y el resultado es sólo un ejemplo." : ""}</p>
              {factores ? (
                <>
                  <div className="rounded-xl bg-muted/60 p-3 text-xs">
                    <p className="font-semibold text-foreground">Supuestos de referencia</p>
                    <ul className="mt-2 space-y-1">
                      <li>Eléctrico: {formato(factores.consumoElectricoKwhPor100Km, 0)} kWh/100 km en el punto de carga, incluidas pérdidas.</li>
                      <li>Gasolina: {formato(factores.consumoGasolinaLitrosPor100Km, 0)} L/100 km.</li>
                      <li>Combustión: {formato(factores.factorGasolinaKgCo2PorLitro, 3)} kg CO₂/L (EPA).</li>
                      <li>Red de {factores.pais}: {formato(factores.factorRedKgCo2ePorKwh, 3)} kg CO₂e/kWh · año {factores.anioFactorRed}.</li>
                    </ul>
                  </div>
                  <p className="text-xs">Reducción estimada = emisiones de gasolina para la distancia de referencia − emisiones de la electricidad de la carga. Los consumos son supuestos ilustrativos, no características verificadas de tu carro.</p>
                  {impacto && (
                    <div className="rounded-xl border border-border p-3 text-xs">
                      <p>Energía de la sesión: {formato(energiaKwh!)} kWh.</p>
                      <p>Gasolina de referencia: {formato(impacto.emisionesGasolinaKg)} kg CO₂.</p>
                      <p>Electricidad de la sesión: {formato(impacto.emisionesElectricidadKg)} kg CO₂e.</p>
                    </div>
                  )}
                  <div className="flex flex-col gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                    {fuenteSegura(factores.fuenteRed) && <a href={fuenteSegura(factores.fuenteRed)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">Fuente del factor de red <ExternalLink className="h-3 w-3" /></a>}
                    {fuenteSegura(factores.fuenteGasolina) && <a href={fuenteSegura(factores.fuenteGasolina)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">Fuente de combustión · EPA <ExternalLink className="h-3 w-3" /></a>}
                  </div>
                </>
              ) : <p>Los factores ambientales no están disponibles. No mostraremos un ahorro sin una referencia válida.</p>}
              <p className="text-xs">El factor eléctrico se mantiene desde la configuración ambiental de EVGreen. No incluye fabricación de baterías o vehículos, infraestructura ni producción y transporte de gasolina. No supone que la energía sea 100 % renovable ni certifica una reducción. Puede variar con el vehículo, conducción y pérdidas reales.</p>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </section>
  );
}
