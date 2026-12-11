import { describe, expect, it } from "vitest";
import {
  getNocEnergyWindows,
  resolveNocSessionEnergy,
  sumNocPeriodEnergy,
  type NocEnergySample,
  type NocEnergyTransaction,
  type NocLiveEnergy,
} from "./noc-energy";

// Todos los valores son sintéticos. Los incrementos normales son de 0.5 kWh
// cada cinco minutos (6 kW en un conector de 7 kW); los picos se inyectan
// deliberadamente como telemetría corrupta, nunca como energía real inferida.
const SESSION_START = "2026-12-10T15:00:00Z";
const UNTIL = new Date("2026-12-10T16:00:00Z");
const DAY = new Date("2026-12-10T05:00:00Z"); // Medianoche de Bogotá.
const tx = (
  overrides: Partial<NocEnergyTransaction> = {}
): NocEnergyTransaction => ({
  id: 101,
  status: "IN_PROGRESS",
  startTime: SESSION_START,
  endTime: null,
  meterStart: 100_000, // Wh, no kWh.
  kwhConsumed: "0",
  ...overrides,
});
const reading = (
  timestamp: NocEnergySample["timestamp"],
  energyKwh?: NocEnergySample["energyKwh"]
): NocEnergySample => ({ timestamp, energyKwh });
const regularReadings = (): NocEnergySample[] => [
  reading(SESSION_START, "100.0000"),
  reading("2026-12-10T15:05:00Z", 100.5),
  reading("2026-12-10T15:10:00Z", "101.0000"),
];
type PeriodInput = Parameters<typeof sumNocPeriodEnergy>[0];
const period = (overrides: Partial<PeriodInput> = {}) =>
  sumNocPeriodEnergy({
    transactions: [tx()],
    samples: new Map([[101, regularReadings()]]),
    powers: new Map([[101, 7]]),
    live: new Map(),
    from: DAY,
    until: UNTIL,
    ...overrides,
  });
const crossingTx = (overrides: Partial<NocEnergyTransaction> = {}) =>
  tx({
    startTime: "2026-12-10T04:50:00Z", // 23:50 del día anterior en Bogotá.
    ...overrides,
  });
const crossingReadings = (): NocEnergySample[] => [
  reading("2026-12-10T04:50:00Z", 100),
  reading("2026-12-10T04:55:00Z", 100.5),
  reading("2026-12-10T05:00:00Z", 101),
  reading("2026-12-10T05:05:00Z", 101.5),
  reading("2026-12-10T05:10:00Z", 102),
];

// No se importan router, esquema, conexión DB, OCPP ni módulos con efectos.
describe("getNocEnergyWindows: calendario Bogotá", () => {
  it.each([
    [
      "2026-12-10T04:59:59.999Z",
      "2026-12-09T05:00:00.000Z",
      "2026-12-01T05:00:00.000Z",
    ],
    [
      "2026-12-10T05:00:00.000Z",
      "2026-12-10T05:00:00.000Z",
      "2026-12-01T05:00:00.000Z",
    ],
    [
      "2026-12-10T23:30:00.000Z",
      "2026-12-10T05:00:00.000Z",
      "2026-12-01T05:00:00.000Z",
    ],
    [
      "2027-01-01T04:59:59.999Z",
      "2026-12-31T05:00:00.000Z",
      "2026-12-01T05:00:00.000Z",
    ],
    [
      "2027-01-01T05:00:00.000Z",
      "2027-01-01T05:00:00.000Z",
      "2027-01-01T05:00:00.000Z",
    ],
    [
      "2028-03-01T04:59:59.999Z",
      "2028-02-29T05:00:00.000Z",
      "2028-02-01T05:00:00.000Z",
    ],
    [
      "2028-03-01T05:00:00.000Z",
      "2028-03-01T05:00:00.000Z",
      "2028-03-01T05:00:00.000Z",
    ],
  ])("resuelve día y mes para %s", (instant, today, month) => {
    const result = getNocEnergyWindows(new Date(instant));
    expect(result.today.toISOString()).toBe(today);
    expect(result.month.toISOString()).toBe(month);
  });

  it("la semana son siete días móviles exactos y conserva hora y milisegundos", () => {
    const now = new Date("2026-12-10T22:40:44.123Z");
    const before = now.toISOString();
    const windows = getNocEnergyWindows(now);
    expect(windows.week.toISOString()).toBe("2026-12-03T22:40:44.123Z");
    expect(windows.week.getTime()).toBe(now.getTime() - 7 * 86_400_000);
    expect(now.toISOString()).toBe(before);
    expect(windows.today).not.toBe(now);
    expect(windows.week).not.toBe(now);
  });

  it("usa Bogotá incluso cuando el instante contiene un offset de otra zona", () => {
    const windows = getNocEnergyWindows(new Date("2026-12-10T00:15:00+09:00"));
    expect(windows.today.toISOString()).toBe("2026-12-09T05:00:00.000Z");
    expect(windows.month.toISOString()).toBe("2026-12-01T05:00:00.000Z");
  });
});

describe("resolveNocSessionEnergy: sólo energía registrada", () => {
  it.each([100_000, "100000", "100000.0000"])(
    "convierte meterStart=%s Wh y conserva las lecturas acumuladas en kWh",
    meterStart => {
      expect(
        resolveNocSessionEnergy(
          tx({ meterStart }),
          regularReadings(),
          7,
          undefined,
          UNTIL
        )
      ).toEqual({ kwh: 1, source: "meter" });
    }
  );

  it("prefiere medición incluso frente a totales live y persistidos mayores", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ kwhConsumed: "2.5" }),
        regularReadings(),
        7,
        {
          currentKwh: 3,
          lastMeterSampleAt: new Date("2026-12-10T15:30:00Z"),
        },
        UNTIL
      )
    ).toEqual({ kwh: 1, source: "meter" });
  });

  it("suma segmentos positivos antes y después de resets, incluido reset a cero", () => {
    const samples = [
      reading(SESSION_START, 100),
      reading("2026-12-10T15:05:00Z", 100.5),
      reading("2026-12-10T15:10:00Z", 2),
      reading("2026-12-10T15:15:00Z", 2.5),
      reading("2026-12-10T15:20:00Z", 0),
      reading("2026-12-10T15:25:00Z", 0.5),
    ];
    expect(resolveNocSessionEnergy(tx(), samples, 7, undefined, UNTIL)).toEqual(
      { kwh: 1.5, source: "meter" }
    );
  });

  it("descarta saltos imposibles sin cambiar el ancla de recuperación", () => {
    expect(
      resolveNocSessionEnergy(
        tx(),
        [
          reading(SESSION_START, 100),
          reading("2026-12-10T15:05:00Z", 100.5),
          reading("2026-12-10T15:10:00Z", 900), // Corrupción sintética.
          reading("2026-12-10T15:15:00Z", 800), // Otra corrupción, no reset válido.
          reading("2026-12-10T15:20:00Z", 101.5),
        ],
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: 1.5, source: "meter" });
  });

  it("no cuenta un salto inicial imposible; usa solamente deltas posteriores", () => {
    expect(
      resolveNocSessionEnergy(
        tx(),
        [
          reading("2026-12-10T15:01:00Z", 110), // Hueco imposible a 7 kW.
          reading("2026-12-10T15:06:00Z", 110.5),
        ],
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: 0.5, source: "meter" });
  });

  it.each([null, undefined, "", "   ", -1, NaN, Infinity])(
    "un meterStart inválido %s no inventa energía previa a la primera lectura",
    meterStart => {
      expect(
        resolveNocSessionEnergy(
          tx({ meterStart }),
          [
            reading("2026-12-10T15:05:00Z", 100),
            reading("2026-12-10T15:10:00Z", 100.5),
          ],
          7,
          undefined,
          UNTIL
        )
      ).toEqual({ kwh: 0.5, source: "meter" });
    }
  );

  it("meterStart superior a la primera lectura tampoco genera consumo negativo", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ meterStart: 110_000 }),
        regularReadings(),
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: 1, source: "meter" });
  });

  it("colapsa duplicados, ordena lecturas y no modifica muestras congeladas", () => {
    const samples = [
      reading("2026-12-10T15:10:00Z", 101),
      reading("2026-12-10T15:05:00Z", 100.5),
      reading(new Date("2026-12-10T15:00:00Z"), 100),
      reading("2026-12-10T10:05:00-05:00", "100.5000"),
      reading(Date.parse("2026-12-10T15:10:00Z"), "101"),
    ];
    samples.forEach(Object.freeze);
    const before = samples.map(sample => ({ ...sample }));
    Object.freeze(samples);
    const transaction = Object.freeze(tx());
    expect(
      resolveNocSessionEnergy(transaction, samples, 7, undefined, UNTIL)
    ).toEqual({ kwh: 1, source: "meter" });
    expect(samples).toEqual(before);
    expect(transaction).toEqual(tx());
  });

  it("excluye timestamps conflictivos completos independientemente del orden", () => {
    const samples = [
      reading(SESSION_START, 100),
      reading("2026-12-10T15:05:00Z", 100.5),
      reading("2026-12-10T15:05:00Z", 2),
      reading("2026-12-10T15:05:00Z", 100.5),
      reading("2026-12-10T15:10:00Z", 101),
    ];
    for (const ordered of [samples, [...samples].reverse()]) {
      expect(
        resolveNocSessionEnergy(tx(), ordered, 7, undefined, UNTIL)
      ).toEqual({ kwh: 1, source: "meter" });
    }
  });

  it.each([null, undefined, "", "  ", -1, "NaN", NaN, Infinity])(
    "no transforma lectura inválida %s en un cero medido",
    energyKwh => {
      expect(
        resolveNocSessionEnergy(
          tx(),
          [reading("2026-12-10T15:05:00Z", energyKwh)],
          7,
          undefined,
          UNTIL
        )
      ).toEqual({ kwh: null, source: "unavailable" });
      expect(
        resolveNocSessionEnergy(
          tx(),
          [...regularReadings(), reading("2026-12-10T15:15:00Z", energyKwh)],
          7,
          undefined,
          UNTIL
        )
      ).toEqual({ kwh: 1, source: "meter" });
    }
  );

  it("ignora muestras preinicio y fechas inválidas", () => {
    expect(
      resolveNocSessionEnergy(
        tx(),
        [
          reading("2026-12-10T14:55:00Z", 1),
          reading("invalid", 2),
          reading(new Date(NaN), 3),
          reading(NaN, 4),
          ...regularReadings(),
        ],
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: 1, source: "meter" });
  });

  it("interpreta fechas SQL e ISO sin zona como UTC y respeta offsets", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ startTime: "2026-12-10 15:00:00" }),
        [
          reading("2026-12-10T15:00:00", 100),
          reading("2026-12-10T10:05:00-05:00", 100.5),
          reading("2026-12-10 15:10:00", 101),
        ],
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: 1, source: "meter" });
  });

  it("incluye la lectura exactamente en until y excluye las posteriores", () => {
    expect(
      resolveNocSessionEnergy(
        tx(),
        [...regularReadings(), reading("2026-12-10T15:15:00Z", 101.5)],
        7,
        undefined,
        new Date("2026-12-10T15:10:00Z")
      )
    ).toEqual({ kwh: 1, source: "meter" });
  });

  it("una muestra futura aislada no convierte pending en cero ni en energía", () => {
    expect(
      resolveNocSessionEnergy(
        tx(),
        [reading("2026-12-10T16:05:00Z", 101)],
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: null, source: "unavailable" });
  });

  it("conserva cero medido legítimo y no lo reemplaza por un fallback positivo", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ meterStart: "0", kwhConsumed: "1" }),
        [reading(SESSION_START, "0"), reading("2026-12-10T15:05:00Z", 0)],
        7,
        { currentKwh: 2, lastMeterSampleAt: new Date("2026-12-10T15:05:00Z") },
        UNTIL
      )
    ).toEqual({ kwh: 0, source: "meter" });
  });

  it("una lectura aislada sin referencia sólo demuestra cero observado", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ meterStart: null }),
        [reading("2026-12-10T15:05:00Z", 100)],
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: 0, source: "meter" });
  });

  it.each([0, "0", null, undefined, "", "   ", -1, NaN, Infinity])(
    "una sesión activa sin muestras y kwhConsumed=%s continúa pendiente",
    kwhConsumed => {
      expect(
        resolveNocSessionEnergy(tx({ kwhConsumed }), [], 7, undefined, UNTIL)
      ).toEqual({ kwh: null, source: "unavailable" });
    }
  );

  it.each([0, "0", 2.5, "2.5000"])(
    "una finalizada sin muestras puede usar su total persistido %s",
    kwhConsumed => {
      expect(
        resolveNocSessionEnergy(
          tx({ status: "COMPLETED", kwhConsumed }),
          [],
          7,
          undefined,
          UNTIL
        )
      ).toEqual({ kwh: Number(kwhConsumed), source: "persisted" });
    }
  );

  it("usa un positivo persistido para una activa sin medición o live válidos", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ kwhConsumed: "2.5000" }),
        [],
        7,
        undefined,
        UNTIL
      )
    ).toEqual({ kwh: 2.5, source: "persisted" });
  });

  it("live con lastMeterSampleAt válido tiene precedencia sobre persistido", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ kwhConsumed: "2.5" }),
        [],
        7,
        {
          currentKwh: 1,
          lastMeterSampleAt: new Date("2026-12-10T15:10:00Z"),
        },
        UNTIL
      )
    ).toEqual({ kwh: 1, source: "live" });
  });

  it("live puede usar lastMeterUpdate sólo cuando no hay lastMeterSampleAt", () => {
    expect(
      resolveNocSessionEnergy(
        tx(),
        [],
        7,
        {
          currentKwh: 1,
          lastMeterSampleAt: null,
          lastMeterUpdate: new Date("2026-12-10T15:10:00Z"),
        },
        UNTIL
      )
    ).toEqual({ kwh: 1, source: "live" });
  });

  it("acepta live exactamente en until y conserva un cero legítimo", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ kwhConsumed: "2.5" }),
        [],
        7,
        {
          currentKwh: 0,
          lastMeterSampleAt: new Date(UNTIL),
        },
        UNTIL
      )
    ).toEqual({ kwh: 0, source: "live" });
  });

  it("ignora live futuro aunque lastMeterUpdate sea anterior y usa persistido", () => {
    expect(
      resolveNocSessionEnergy(
        tx({ kwhConsumed: "2.5" }),
        [],
        7,
        {
          currentKwh: 3,
          lastMeterSampleAt: new Date("2026-12-10T16:05:00Z"),
          lastMeterUpdate: new Date("2026-12-10T15:10:00Z"),
        },
        UNTIL
      )
    ).toEqual({ kwh: 2.5, source: "persisted" });
  });

  it.each([
    { currentKwh: 1 },
    { currentKwh: 1, lastMeterSampleAt: new Date("2026-12-10T16:05:00Z") },
    { currentKwh: 1, lastMeterSampleAt: new Date(NaN) },
    { currentKwh: -1, lastMeterSampleAt: new Date("2026-12-10T15:10:00Z") },
    { currentKwh: NaN, lastMeterSampleAt: new Date("2026-12-10T15:10:00Z") },
    {
      currentKwh: Infinity,
      lastMeterSampleAt: new Date("2026-12-10T15:10:00Z"),
    },
  ] satisfies NocLiveEnergy[])("no usa un fallback live inválido: %j", live => {
    expect(resolveNocSessionEnergy(tx(), [], 7, live, UNTIL)).toEqual({
      kwh: null,
      source: "unavailable",
    });
    expect(
      resolveNocSessionEnergy(tx({ kwhConsumed: "2.5" }), [], 7, live, UNTIL)
    ).toEqual({ kwh: 2.5, source: "persisted" });
  });

  it.each([undefined, NaN, Infinity, -7])(
    "límite de potencia inválido %s no integra energía",
    power => {
      expect(
        resolveNocSessionEnergy(tx(), [], power, undefined, UNTIL)
      ).toEqual({ kwh: null, source: "unavailable" });
      expect(
        resolveNocSessionEnergy(
          tx(),
          regularReadings(),
          power,
          undefined,
          UNTIL
        )
      ).toEqual({ kwh: 1, source: "meter" });
    }
  );

  it("usa potencia únicamente como límite físico, nunca como estimador", () => {
    expect(
      resolveNocSessionEnergy(tx(), regularReadings(), 7, undefined, UNTIL)
    ).toEqual(
      resolveNocSessionEnergy(tx(), regularReadings(), 150, undefined, UNTIL)
    );
    const liveWithOnlyPowerAndSoc: NocLiveEnergy & {
      currentPower: number;
      soc: number;
    } = {
      currentKwh: NaN,
      currentPower: 7,
      soc: 70,
      lastMeterSampleAt: new Date("2026-12-10T15:10:00Z"),
    };
    expect(
      resolveNocSessionEnergy(tx(), [], 7, liveWithOnlyPowerAndSoc, UNTIL)
    ).toEqual({ kwh: null, source: "unavailable" });
  });

  it("respeta límite cero sin fabricar deltas positivos", () => {
    expect(
      resolveNocSessionEnergy(tx(), regularReadings(), 0, undefined, UNTIL)
    ).toEqual({ kwh: 0, source: "meter" });
  });
});

describe("sumNocPeriodEnergy: activas, finalizadas y deduplicación", () => {
  it("suma activa medida y finalizada persistida una vez cada una", () => {
    expect(
      period({
        transactions: [
          tx(),
          tx({
            id: 202,
            status: "COMPLETED",
            startTime: "2026-12-10T06:00:00Z",
            endTime: "2026-12-10T06:30:00Z",
            kwhConsumed: "2.5",
          }),
        ],
      })
    ).toEqual({ kwh: 3.5, pendingSessions: 0 });
  });

  it("la finalizada íntegra conserva su total persistido, sin sumar además medidor o live", () => {
    expect(
      period({
        transactions: [
          tx({
            status: "COMPLETED",
            endTime: "2026-12-10T15:30:00Z",
            kwhConsumed: "2.5",
          }),
        ],
        live: new Map([
          [
            101,
            {
              currentKwh: 3,
              lastMeterSampleAt: new Date("2026-12-10T15:30:00Z"),
            },
          ],
        ]),
      })
    ).toEqual({ kwh: 2.5, pendingSessions: 0 });
  });

  it.each([false, true])(
    "la copia COMPLETED gana sin importar el orden (invertido=%s)",
    reversed => {
      const active = tx();
      const completed = tx({
        status: "COMPLETED",
        endTime: "2026-12-10T15:30:00Z",
        kwhConsumed: "2.5",
      });
      const transactions = reversed
        ? [completed, active, active]
        : [active, active, completed];
      expect(period({ transactions })).toEqual({
        kwh: 2.5,
        pendingSessions: 0,
      });
    }
  );

  it("duplicados activos no multiplican ni energía ni contador de pendientes", () => {
    expect(period({ transactions: [tx(), tx(), tx()] })).toEqual({
      kwh: 1,
      pendingSessions: 0,
    });
    expect(
      period({ transactions: [tx(), tx(), tx()], samples: new Map() })
    ).toEqual({ kwh: 0, pendingSessions: 1 });
  });

  it("duplicados finalizados no multiplican un total de cierre", () => {
    const completed = tx({
      status: "COMPLETED",
      endTime: "2026-12-10T15:10:00Z",
      kwhConsumed: "1",
    });
    expect(
      period({ transactions: [completed, completed, { ...completed }] })
    ).toEqual({ kwh: 1, pendingSessions: 0 });
  });

  it("al terminar la sesión no se añade su consumo anterior por segunda vez", () => {
    const active = tx();
    const completed = tx({
      status: "COMPLETED",
      endTime: "2026-12-10T15:10:00Z",
      kwhConsumed: "1",
    });
    const before = period({ transactions: [active] });
    expect(before).toEqual({ kwh: 1, pendingSessions: 0 });
    expect(period({ transactions: [active, completed] })).toEqual(before);
    expect(period({ transactions: [completed] })).toEqual(before);
  });

  it("IDs distintos en el mismo instante sí representan sesiones distintas", () => {
    expect(
      period({
        transactions: [tx(), tx({ id: 202 })],
        samples: new Map([
          [101, regularReadings()],
          [202, regularReadings()],
        ]),
        powers: new Map([
          [101, 7],
          [202, 7],
        ]),
      })
    ).toEqual({ kwh: 2, pendingSessions: 0 });
  });

  it("no confunde cero finalizado con pending ni deja que un live lo reemplace", () => {
    expect(
      period({
        transactions: [
          tx({
            status: "COMPLETED",
            endTime: "2026-12-10T15:10:00Z",
            kwhConsumed: "0",
          }),
        ],
      })
    ).toEqual({ kwh: 0, pendingSessions: 0 });
  });

  it("cero medido activo es disponible, pero cero persistido activo sin muestras es pendiente", () => {
    expect(
      period({ samples: new Map([[101, [reading(SESSION_START, 100)]]]) })
    ).toEqual({ kwh: 0, pendingSessions: 0 });
    expect(period({ samples: new Map() })).toEqual({
      kwh: 0,
      pendingSessions: 1,
    });
  });

  it("usa fallback live activo y positivo persistido sin sumar sus dos fuentes", () => {
    expect(
      period({
        transactions: [tx({ kwhConsumed: "2.5" })],
        samples: new Map(),
        live: new Map([
          [
            101,
            {
              currentKwh: 1,
              lastMeterUpdate: new Date("2026-12-10T15:10:00Z"),
            },
          ],
        ]),
      })
    ).toEqual({ kwh: 1, pendingSessions: 0 });
    expect(
      period({ transactions: [tx({ kwhConsumed: "2.5" })], samples: new Map() })
    ).toEqual({ kwh: 2.5, pendingSessions: 0 });
  });

  it("finalizada íntegra con total inválido recurre a la medición, o marca pendiente sin ella", () => {
    const completed = tx({
      status: "COMPLETED",
      endTime: "2026-12-10T15:10:00Z",
      kwhConsumed: null,
    });
    expect(period({ transactions: [completed] })).toEqual({
      kwh: 1,
      pendingSessions: 0,
    });
    expect(period({ transactions: [completed], samples: new Map() })).toEqual({
      kwh: 0,
      pendingSessions: 1,
    });
  });

  it("cuenta únicamente las sesiones disponibles y devuelve pendientes separados", () => {
    expect(
      period({
        transactions: [
          tx(),
          tx({ id: 202 }),
          tx({
            id: 303,
            status: "COMPLETED",
            startTime: "2026-12-10T06:00:00Z",
            endTime: "2026-12-10T06:30:00Z",
            kwhConsumed: "2.5",
          }),
          tx({ id: 404 }),
        ],
      })
    ).toEqual({ kwh: 3.5, pendingSessions: 2 });
  });

  it.each(["PENDING", "FAILED", "CANCELLED", "STOPPED", "completed", ""])(
    "ignora status fuera del contrato (%s), incluso con energía positiva",
    status =>
      expect(
        period({ transactions: [tx({ status, kwhConsumed: "2.5" })] })
      ).toEqual({ kwh: 0, pendingSessions: 0 })
  );

  it("ignora transacciones futuras y las terminadas antes del período", () => {
    expect(
      period({
        transactions: [
          tx({ startTime: "2026-12-10T16:00:00.001Z", kwhConsumed: "1" }),
          tx({
            id: 202,
            status: "COMPLETED",
            startTime: "2026-12-10T04:00:00Z",
            endTime: "2026-12-10T04:59:59.999Z",
            kwhConsumed: "2.5",
          }),
        ],
      })
    ).toEqual({ kwh: 0, pendingSessions: 0 });
  });

  it.each([
    { startTime: "invalid" },
    { startTime: new Date(NaN) },
    { endTime: "invalid" },
    { endTime: new Date(NaN) },
  ])("ignora fechas inválidas sin contaminar la suma: %j", overrides => {
    expect(period({ transactions: [tx(overrides)] })).toEqual({
      kwh: 0,
      pendingSessions: 0,
    });
  });

  it("incluye una finalizada que empieza en from y termina exactamente en until", () => {
    expect(
      period({
        transactions: [
          tx({
            status: "COMPLETED",
            startTime: DAY,
            endTime: UNTIL,
            kwhConsumed: "2.5",
          }),
        ],
      })
    ).toEqual({ kwh: 2.5, pendingSessions: 0 });
  });

  it("una activa que empieza exactamente en until puede demostrar cero", () => {
    expect(
      period({
        transactions: [tx({ startTime: UNTIL })],
        samples: new Map([[101, [reading(UNTIL, 100)]]]),
      })
    ).toEqual({ kwh: 0, pendingSessions: 0 });
  });

  it("redondea el agregado a cuatro decimales de kWh", () => {
    expect(
      period({
        transactions: [
          tx({
            status: "COMPLETED",
            endTime: "2026-12-10T15:10:00Z",
            kwhConsumed: "0.12345",
          }),
          tx({
            id: 202,
            status: "COMPLETED",
            endTime: "2026-12-10T15:10:00Z",
            kwhConsumed: "0.23456",
          }),
        ],
      })
    ).toEqual({ kwh: 0.358, pendingSessions: 0 });
  });

  it("listas vacías no requieren DB, API ni potencia", () => {
    expect(
      period({
        transactions: [],
        samples: new Map(),
        powers: new Map(),
        live: new Map(),
      })
    ).toEqual({ kwh: 0, pendingSessions: 0 });
  });
});

describe("sumNocPeriodEnergy: cruces y atribución por fecha de lectura", () => {
  it.each(["IN_PROGRESS", "COMPLETED"])(
    "al cruzar medianoche %s sólo atribuye deltas leídos desde medianoche Bogotá",
    status => {
      expect(
        period({
          transactions: [
            crossingTx({
              status,
              endTime: status === "COMPLETED" ? "2026-12-10T05:10:00Z" : null,
              kwhConsumed: "2",
            }),
          ],
          samples: new Map([[101, crossingReadings()]]),
        })
      ).toEqual({ kwh: 1.5, pendingSessions: 0 });
    }
  );

  it("la lectura exactamente en from pertenece al período nuevo; no se interpola", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T04:50:00Z", 100),
              reading("2026-12-10T04:55:00Z", 100.5),
              reading("2026-12-10T05:00:00Z", 101),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 0.5, pendingSessions: 0 });
  });

  it("cuando el intervalo atraviesa el corte se asigna el delta observado a su lectura final", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T04:50:00Z", 100),
              reading("2026-12-10T04:55:00Z", 100.5),
              reading("2026-12-10T05:05:00Z", 101.5),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 1, pendingSessions: 0 });
  });

  it("si termina exactamente en from cuenta sólo el incremento cuya lectura cae en el límite", () => {
    expect(
      period({
        transactions: [
          crossingTx({ status: "COMPLETED", endTime: DAY, kwhConsumed: "1" }),
        ],
        samples: new Map([[101, crossingReadings().slice(0, 3)]]),
      })
    ).toEqual({ kwh: 0.5, pendingSessions: 0 });
  });

  it("cruce de mes y año usa el mes Bogotá, no la fecha UTC del inicio", () => {
    const now = new Date("2027-01-01T05:10:00Z");
    const windows = getNocEnergyWindows(now);
    const transactions = [
      tx({
        startTime: "2027-01-01T04:50:00Z",
        status: "COMPLETED",
        endTime: now,
        kwhConsumed: "2",
      }),
    ];
    const samples = new Map([
      [
        101,
        [
          reading("2027-01-01T04:50:00Z", 100),
          reading("2027-01-01T04:55:00Z", 100.5),
          reading("2027-01-01T05:00:00Z", 101),
          reading("2027-01-01T05:05:00Z", 101.5),
          reading(now, 102),
        ],
      ],
    ]);
    expect(
      period({ transactions, samples, from: windows.month, until: now })
    ).toEqual({ kwh: 1.5, pendingSessions: 0 });
    expect(
      period({ transactions, samples, from: windows.today, until: now })
    ).toEqual({ kwh: 1.5, pendingSessions: 0 });
  });

  it("una sesión del día anterior dentro del mes cuenta toda su energía mensual pero no diaria", () => {
    const transactions = [
      crossingTx({
        status: "COMPLETED",
        endTime: "2026-12-10T05:10:00Z",
        kwhConsumed: "2",
      }),
    ];
    const samples = new Map([[101, crossingReadings()]]);
    expect(
      period({ transactions, samples, from: new Date("2026-12-01T05:00:00Z") })
    ).toEqual({ kwh: 2, pendingSessions: 0 });
    expect(period({ transactions, samples, from: DAY })).toEqual({
      kwh: 1.5,
      pendingSessions: 0,
    });
  });

  it("el mismo contrato aplica al corte móvil de semana", () => {
    expect(
      period({
        transactions: [tx({ startTime: "2026-12-03T15:50:00Z" })],
        from: new Date("2026-12-03T16:00:00Z"),
        samples: new Map([
          [
            101,
            [
              reading("2026-12-03T15:50:00Z", 100),
              reading("2026-12-03T15:55:00Z", 100.5),
              reading("2026-12-03T16:00:00Z", 101),
              reading("2026-12-03T16:05:00Z", 101.5),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 1, pendingSessions: 0 });
  });

  it("sin muestra anterior no atribuye el acumulado previo a la primera lectura interior", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T05:00:00Z", 101),
              reading("2026-12-10T05:05:00Z", 101.5),
              reading("2026-12-10T05:10:00Z", 102),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 1, pendingSessions: 1 });
  });

  it("primera lectura interior posterior a from sólo sirve como ancla, no energía previa", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T05:05:00Z", 101.5),
              reading("2026-12-10T05:10:00Z", 102),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 0.5, pendingSessions: 1 });
  });

  it("un timestamp interior conflictivo no oculta los deltas de las siguientes lecturas válidas", () => {
    // El resolver central excluye entero 05:00 por conflicto. La primera
    // referencia utilizable es 05:05; sólo 05:05->05:10 demuestra 0.5 kWh.
    const readings = [
      reading("2026-12-10T05:00:00Z", 101),
      reading("2026-12-10T05:00:00Z", 2),
      reading("2026-12-10T05:05:00Z", 101.5),
      reading("2026-12-10T05:10:00Z", 102),
    ];
    for (const ordered of [readings, [...readings].reverse()]) {
      expect(
        period({
          transactions: [crossingTx()],
          samples: new Map([[101, ordered]]),
        })
      ).toEqual({ kwh: 0.5, pendingSessions: 1 });
    }
  });

  it("una única muestra interior sin anterior aporta cero y conserva la sesión pendiente", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([[101, [reading("2026-12-10T05:05:00Z", 101.5)]]]),
      })
    ).toEqual({ kwh: 0, pendingSessions: 1 });
  });

  it("lecturas inválidas antes del corte no crean una referencia anterior falsa", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T04:55:00Z", null),
              reading("2026-12-10T04:59:00Z", ""),
              reading("2026-12-10T05:00:00Z", 101),
              reading("2026-12-10T05:05:00Z", 101.5),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 0.5, pendingSessions: 1 });
  });

  it("una lectura preinicio tampoco demuestra el acumulado anterior al corte", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T04:45:00Z", 99.5),
              reading("2026-12-10T05:00:00Z", 101),
              reading("2026-12-10T05:05:00Z", 101.5),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 0.5, pendingSessions: 1 });
  });

  it("cruce sin muestras temporales sigue pendiente aunque existan live y persistido", () => {
    expect(
      period({
        transactions: [
          crossingTx({
            status: "COMPLETED",
            endTime: "2026-12-10T05:10:00Z",
            kwhConsumed: "2",
          }),
        ],
        samples: new Map(),
        live: new Map([
          [
            101,
            {
              currentKwh: 2,
              lastMeterSampleAt: new Date("2026-12-10T05:10:00Z"),
            },
          ],
        ]),
      })
    ).toEqual({ kwh: 0, pendingSessions: 1 });
  });

  it("lecturas sólo anteriores al corte no generan consumo nuevo", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([[101, crossingReadings().slice(0, 2)]]),
      })
    ).toEqual({ kwh: 0, pendingSessions: 0 });
  });

  it("no cuenta lecturas posteriores a until en el cruce; sí la exactamente en until", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([[101, crossingReadings()]]),
        until: new Date("2026-12-10T05:05:00Z"),
      })
    ).toEqual({ kwh: 1, pendingSessions: 0 });
  });

  it("cruce con sólo muestras futuras continúa pendiente y no usa el total persistido", () => {
    expect(
      period({
        transactions: [crossingTx({ kwhConsumed: "2" })],
        samples: new Map([[101, [reading("2026-12-10T16:05:00Z", 102)]]]),
      })
    ).toEqual({ kwh: 0, pendingSessions: 1 });
  });

  it("reset en el límite no cuenta el retroceso y conserva sólo incrementos posteriores", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T04:50:00Z", 100),
              reading("2026-12-10T04:55:00Z", 100.5),
              reading("2026-12-10T05:00:00Z", 0),
              reading("2026-12-10T05:05:00Z", 0.5),
              reading("2026-12-10T05:10:00Z", 1),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 1, pendingSessions: 0 });
  });

  it("pico corrupto en el límite no contamina el delta del período", () => {
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([
          [
            101,
            [
              reading("2026-12-10T04:50:00Z", 100),
              reading("2026-12-10T04:55:00Z", 100.5),
              reading("2026-12-10T05:00:00Z", 900),
              reading("2026-12-10T05:05:00Z", 101.5),
            ],
          ],
        ]),
      })
    ).toEqual({ kwh: 1, pendingSessions: 0 });
  });

  it("deduplicar una finalización que cruza medianoche tampoco duplica los deltas", () => {
    const active = crossingTx();
    const completed = crossingTx({
      status: "COMPLETED",
      endTime: "2026-12-10T05:10:00Z",
      kwhConsumed: "2",
    });
    expect(
      period({
        transactions: [active, completed, active],
        samples: new Map([[101, crossingReadings()]]),
      })
    ).toEqual({ kwh: 1.5, pendingSessions: 0 });
  });

  it("sin integrar potencia ni SOC: duración y telemetría no energética dejan pending", () => {
    const onlyNonEnergy: NocEnergySample & { powerKw: number; soc: number } = {
      timestamp: "2026-12-10T05:05:00Z",
      powerKw: 7,
      soc: 70,
    };
    expect(
      period({
        transactions: [crossingTx()],
        samples: new Map([[101, [onlyNonEnergy]]]),
      })
    ).toEqual({ kwh: 0, pendingSessions: 1 });
    expect(
      period({
        samples: new Map([
          [101, [{ ...onlyNonEnergy, timestamp: "2026-12-10T15:05:00Z" }]],
        ]),
      })
    ).toEqual({ kwh: 0, pendingSessions: 1 });
  });

  it("no muta transacciones, muestras, mapas ni fechas al ordenar y deduplicar", () => {
    const active = Object.freeze(crossingTx());
    const completed = Object.freeze(
      crossingTx({
        status: "COMPLETED",
        endTime: "2026-12-10T05:10:00Z",
        kwhConsumed: "2",
      })
    );
    const transactions = [active, completed, active];
    const readings = crossingReadings().reverse();
    readings.forEach(Object.freeze);
    Object.freeze(transactions);
    Object.freeze(readings);
    const samples = new Map([[101, readings]]);
    const powers = new Map([[101, 7]]);
    const live = new Map<number, NocLiveEnergy>();
    const before = {
      transactions: [...transactions],
      readings: [...readings],
      samples: [...samples],
      powers: [...powers],
      live: [...live],
      from: DAY.toISOString(),
      until: UNTIL.toISOString(),
    };
    expect(period({ transactions, samples, powers, live })).toEqual({
      kwh: 1.5,
      pendingSessions: 0,
    });
    expect(transactions).toEqual(before.transactions);
    expect(readings).toEqual(before.readings);
    expect([...samples]).toEqual(before.samples);
    expect(samples.get(101)).toBe(readings);
    expect([...powers]).toEqual(before.powers);
    expect([...live]).toEqual(before.live);
    expect(DAY.toISOString()).toBe(before.from);
    expect(UNTIL.toISOString()).toBe(before.until);
  });
});
