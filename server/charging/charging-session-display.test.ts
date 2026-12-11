import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import {
  FACTORES_IMPACTO_CARGA,
  esSocValido,
  estimarImpactoCarga,
  obtenerIndicadorCarga,
  obtenerUltimoSocMedido,
} from "../../shared/charging-session-display";
import { ChargingGauge } from "../../client/src/components/ChargingGauge";

const ahora = Date.parse("2026-12-11T03:00:00Z");
const base = {
  energiaSesionKwh: 5,
  tieneEnergiaMedida: true,
  telemetria: "live" as const,
  ahora,
};

describe("indicador de sesión basado en evidencia", () => {
  it("muestra energía en AC sin SoC y no inventa un porcentaje", () => {
    expect(obtenerIndicadorCarga(base)).toEqual({ modo: "energia", valor: 5, energiaKwh: 5, lecturaAnterior: false });
  });
  it("conserva SoC real y reciente en DC o AC capaz de reportarlo", () => {
    expect(obtenerIndicadorCarga({ ...base, socMedido: 63, fechaSoc: ahora - 60_000 })).toMatchObject({ modo: "soc", valor: 63 });
  });
  it.each([0, 100])("acepta SoC válido en el límite %s", (socMedido) => {
    expect(obtenerIndicadorCarga({ ...base, socMedido, fechaSoc: ahora })).toMatchObject({ modo: "soc", valor: socMedido });
  });
  it.each([-1, 101, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, "63"])("rechaza SoC inválido %s", (socMedido) => {
    expect(esSocValido(socMedido)).toBe(false);
    expect(obtenerIndicadorCarga({ ...base, socMedido: socMedido as number, fechaSoc: ahora }).modo).toBe("energia");
  });
  it("no presenta un SoC sin fecha como lectura vigente", () => {
    expect(obtenerIndicadorCarga({ ...base, socMedido: 63 }).modo).toBe("energia");
  });
  it("la telemetría de energía fresca no rejuvenece un SoC antiguo", () => {
    expect(obtenerIndicadorCarga({ ...base, socMedido: 63, fechaSoc: ahora - 8 * 60_000 }).modo).toBe("energia");
  });
  it("no acepta una muestra en el futuro", () => {
    expect(obtenerIndicadorCarga({ ...base, socMedido: 63, fechaSoc: ahora + 120_000 }).modo).toBe("energia");
  });
  it.each(["delayed", "stale", "unavailable"] as const)("conserva sólo energía medida y rotula la lectura anterior si %s", (telemetria) => {
    expect(obtenerIndicadorCarga({ ...base, socMedido: 63, fechaSoc: ahora, telemetria })).toEqual({ modo: "energia", valor: 5, energiaKwh: 5, lecturaAnterior: true });
  });
  it("sin medición no muestra un 0kWh inventado ni acepta un acumulado sin respaldo", () => {
    expect(obtenerIndicadorCarga({ ...base, energiaSesionKwh: 13595, tieneEnergiaMedida: false })).toMatchObject({ modo: "energia", valor: null, energiaKwh: null });
  });
  it("cero medido es diferente de una lectura ausente", () => {
    expect(obtenerIndicadorCarga({ ...base, energiaSesionKwh: 0 }).valor).toBe(0);
    expect(obtenerIndicadorCarga({ ...base, energiaSesionKwh: null }).valor).toBeNull();
  });
  it.each([-5, Number.NaN, Number.POSITIVE_INFINITY])("no muestra energía inválida %s", (energiaSesionKwh) => {
    expect(obtenerIndicadorCarga({ ...base, energiaSesionKwh }).valor).toBeNull();
  });
  it("etiqueta la simulación sin pretender que su SoC sea medido", () => {
    expect(obtenerIndicadorCarga({ ...base, socMedido: 80, fechaSoc: ahora, tieneEnergiaMedida: false, simulacion: true })).toMatchObject({ modo: "energia", valor: 5 });
  });
});

describe("fecha de SoC real independiente de las lecturas de energía", () => {
  const inicio = ahora - 20 * 60_000;
  it("elige la muestra más reciente que contiene SoC sin depender del orden", () => {
    expect(obtenerUltimoSocMedido([
      { timestamp: ahora - 60_000, soc: 67 },
      { timestamp: ahora, soc: null },
      { timestamp: ahora - 120_000, soc: 65 },
    ], inicio, ahora)).toEqual({ soc: 67, fecha: ahora - 60_000 });
  });
  it("descarta muestras fuera de sesión, inválidas o futuras", () => {
    expect(obtenerUltimoSocMedido([
      { timestamp: inicio - 1, soc: 90 },
      { timestamp: ahora, soc: 101 },
      { timestamp: ahora + 31_000, soc: 80 },
      { timestamp: "invalid", soc: 80 },
    ], inicio, ahora)).toEqual({ soc: null, fecha: null });
  });
  it("no inventa una medición con sesión sin fecha válida", () => {
    expect(obtenerUltimoSocMedido([{ timestamp: ahora, soc: 80 }], "invalid", ahora).soc).toBeNull();
  });
});

describe("estimación ambiental trazable, independiente de facturación", () => {
  it("aplica el factor de inventario de red 0.220, no el factor solar 0.660", () => {
    const resultado = estimarImpactoCarga(5, FACTORES_IMPACTO_CARGA)!;
    expect(resultado.emisionesElectricidadKg).toBeCloseTo(1.1, 8);
    expect(resultado.emisionesGasolinaKg).toBeCloseTo(3.52154554396, 8);
    expect(resultado.reduccionEstimadaKg).toBeCloseTo(2.42154554396, 8);
  });
  it("escala con energía de sesión y no con SoC/capacidad/contador histórico", () => {
    const cinco = estimarImpactoCarga(5, FACTORES_IMPACTO_CARGA)!;
    const diez = estimarImpactoCarga(10, FACTORES_IMPACTO_CARGA)!;
    expect(diez.reduccionEstimadaKg).toBeCloseTo(cinco.reduccionEstimadaKg * 2);
  });
  it("no anuncia ahorro cuando la red supera la referencia", () => {
    expect(estimarImpactoCarga(5, { ...FACTORES_IMPACTO_CARGA, factorRedKgCo2ePorKwh: 2 })!.reduccionEstimadaKg).toBeLessThan(0);
  });
  it("cero kWh medidos genera cero reducción", () => {
    expect(estimarImpactoCarga(0, FACTORES_IMPACTO_CARGA)!.reduccionEstimadaKg).toBe(0);
  });
  it.each([null, -1, Number.NaN, Number.POSITIVE_INFINITY])("sin energía válida %s no anuncia beneficio", (energia) => {
    expect(estimarImpactoCarga(energia, FACTORES_IMPACTO_CARGA)).toBeNull();
  });
  it("sin factores o con factores inválidos no anuncia beneficio", () => {
    expect(estimarImpactoCarga(5, null)).toBeNull();
    expect(estimarImpactoCarga(5, { ...FACTORES_IMPACTO_CARGA, consumoElectricoKwhPor100Km: 0 })).toBeNull();
    expect(estimarImpactoCarga(5, { ...FACTORES_IMPACTO_CARGA, factorRedKgCo2ePorKwh: -1 })).toBeNull();
  });
});

describe("renderizado accesible del indicador", () => {
  it("modo energía sin arco de porcentaje ni una meta inventada", () => {
    const html = renderToStaticMarkup(createElement(ChargingGauge, { mode: "energia", energyKwh: 5.25, statusLabel: "Cargando" }));
    expect(html).toContain("5,25");
    expect(html).toContain("Energía entregada");
    expect(html).toContain("kWh · esta sesión");
    expect(html).toContain('data-testid="energy-outline"');
    expect(html).not.toContain('data-testid="soc-progress"');
    expect(html).not.toContain("Objetivo:");
    expect(html).toContain('role="img"');
  });
  it("modo SoC conserva el arco y su objetivo", () => {
    const html = renderToStaticMarkup(createElement(ChargingGauge, { mode: "soc", percentage: 63, targetPercentage: 80 }));
    expect(html).toContain("Batería del vehículo");
    expect(html).toContain('data-testid="soc-progress"');
    expect(html).toContain("Objetivo:");
    expect(html).not.toContain("energy-outline");
  });
  it("ausencia de medición no se convierte en cero", () => {
    const html = renderToStaticMarkup(createElement(ChargingGauge, { mode: "energia", energyKwh: null }));
    expect(html).toContain("—");
    expect(html).toContain("Esperando datos");
  });
  it("cada SVG utiliza IDs únicos, incluso si se renderizan dos indicadores", () => {
    const html = renderToStaticMarkup(createElement("div", null,
      createElement(ChargingGauge, { mode: "energia", energyKwh: 2 }),
      createElement(ChargingGauge, { mode: "soc", percentage: 60 }),
    ));
    const ids = [...html.matchAll(/id="(carga-gradiente-[^"]+)"/g)].map(match => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
  it("la nueva UI conserva las protecciones de parada y no usa porcentaje manual en el gauge", () => {
    const monitor = fs.readFileSync("client/src/pages/user/ChargingMonitor.tsx", "utf8");
    expect(monitor).toContain("hasMeasuredSessionEnergy === true");
    expect(monitor).toContain("socMedido: (session as any).reportedSoc");
    expect(monitor).toContain("Ajustes de SoC estimado (opcional)");
    expect(monitor).toContain("No necesitas ingresar el SoC");
    expect(monitor).toContain("hasAuthoritativeSoc(realSocVal, socSourceVal)");
    expect(monitor).not.toContain("percentage={progressPercentage}");
    const impact = fs.readFileSync("client/src/components/ChargingImpact.tsx", "utf8");
    expect(impact).toContain("5 * 60 * 1000");
    expect(impact).toContain("refetchInterval: false");
    expect(impact).toContain("ni un bono de carbono");
  });
});
