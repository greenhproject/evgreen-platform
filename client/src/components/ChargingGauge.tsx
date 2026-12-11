/** Indicador contextual: batería medida o energía entregada por el cargador. */
import * as React from "react";
import { useId } from "react";
import { BatteryCharging, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

interface ChargingGaugeProps {
  percentage?: number;
  targetPercentage?: number;
  mode?: "soc" | "energia";
  energyKwh?: number | null;
  size?: number;
  strokeWidth?: number;
  isCharging?: boolean;
  statusLabel?: string;
  isStale?: boolean;
  isSimulation?: boolean;
  className?: string;
}

export function ChargingGauge({
  percentage = 0,
  targetPercentage = 100,
  mode = "soc",
  energyKwh = null,
  size = 280,
  strokeWidth = 18,
  isCharging = false,
  statusLabel = "Esperando datos",
  isStale = false,
  isSimulation = false,
  className,
}: ChargingGaugeProps) {
  const id = useId().replace(/:/g, "");
  const gradientId = `carga-gradiente-${id}`;
  const esEnergia = mode === "energia";
  const porcentajeValido = Number.isFinite(percentage) && percentage >= 0 && percentage <= 100;
  const energiaValida = typeof energyKwh === "number" && Number.isFinite(energyKwh) && energyKwh >= 0;
  const porcentaje = porcentajeValido ? percentage : 0;
  const objetivo = Math.min(100, Math.max(0, targetPercentage));
  const center = size / 2;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const color = isStale ? "#94a3b8" : "#10b981";
  const valor = esEnergia
    ? energiaValida ? energyKwh.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"
    : porcentajeValido ? Math.round(porcentaje).toString() : "—";
  const etiqueta = esEnergia ? "Energía entregada" : "Batería del vehículo";
  const Icono = esEnergia ? Zap : BatteryCharging;

  return (
    <div
      className={cn("relative inline-flex max-w-full items-center justify-center", className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${etiqueta}: ${valor} ${esEnergia ? "kWh en esta sesión" : "por ciento"}. ${statusLabel}${isSimulation ? ". Simulación" : ""}`}
      data-testid="charging-gauge"
      data-mode={mode}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={isStale ? "#cbd5e1" : "#6ee7b7"} />
          </linearGradient>
        </defs>
        <circle cx={center} cy={center} r={radius} fill="none" stroke="currentColor" strokeWidth={strokeWidth} className="text-muted/60" />
        {esEnergia ? (
          // Contorno decorativo, NO progreso: no existe una meta de kWh elegida.
          <circle cx={center} cy={center} r={radius} fill="none" stroke={`url(#${gradientId})`} strokeWidth={2} opacity={0.7} data-testid="energy-outline" />
        ) : (
          <>
            {objetivo < 100 && (
              <circle cx={center} cy={center} r={radius} fill="none" stroke="currentColor" strokeWidth={strokeWidth}
                strokeDasharray={circumference} strokeDashoffset={circumference * (1 - objetivo / 100)}
                strokeLinecap="round" className="text-muted-foreground/20" />
            )}
            <circle cx={center} cy={center} r={radius} fill="none" stroke={`url(#${gradientId})`} strokeWidth={strokeWidth}
              strokeDasharray={circumference} strokeDashoffset={circumference * (1 - porcentaje / 100)} strokeLinecap="round"
              className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none" data-testid="soc-progress" />
          </>
        )}
      </svg>
      <div className="absolute inset-6 flex flex-col items-center justify-center text-center" aria-hidden="true">
        <div className="mb-2 rounded-full bg-emerald-500/10 p-2.5 text-emerald-600 dark:text-emerald-400">
          <Icono className="h-5 w-5" />
        </div>
        <span className="text-[11px] font-semibold tracking-wide text-muted-foreground">{etiqueta}</span>
        <div className="mt-1 flex max-w-full items-baseline justify-center gap-1">
          <span className={cn("font-bold tracking-tight tabular-nums", valor.length > 6 ? "text-3xl" : "text-5xl")} style={{ color }}>{valor}</span>
          {!esEnergia && <span className="text-xl text-muted-foreground">%</span>}
        </div>
        {esEnergia && <span className="mt-0.5 text-sm font-semibold text-foreground">kWh · esta sesión</span>}
        {!esEnergia && objetivo < 100 && <span className="mt-1 text-xs text-muted-foreground">Objetivo: {Math.round(objetivo)}%</span>}
        <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", isCharging ? "bg-emerald-500 motion-safe:animate-pulse" : "bg-slate-400")} />
          {statusLabel}
        </div>
        {isSimulation && <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-amber-600">Simulación</span>}
      </div>
    </div>
  );
}

export default ChargingGauge;
