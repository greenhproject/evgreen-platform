import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Sólo lectura de código: no importa ni ejecuta router, React, DB, API u OCPP.
function parseSource(relativePath: string) {
  const filename = fileURLToPath(new URL(relativePath, import.meta.url));
  return ts.createSourceFile(
    filename,
    readFileSync(filename, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    filename.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
}
function nodes<T extends ts.Node>(
  root: ts.Node,
  guard: (node: ts.Node) => node is T
): T[] {
  const result: T[] = [];
  function visit(node: ts.Node) {
    if (guard(node)) result.push(node);
    ts.forEachChild(node, visit);
  }
  visit(root);
  return result;
}
function propertyName(node: ts.PropertyAssignment) {
  return ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)
    ? node.name.text
    : node.name.getText();
}
function property(root: ts.Node, name: string) {
  const candidates = ts.isObjectLiteralExpression(root)
    ? root.properties.filter(ts.isPropertyAssignment)
    : nodes(root, ts.isPropertyAssignment);
  const matches = candidates.filter(node => propertyName(node) === name);
  expect(matches, `Se esperaba exactamente una propiedad ${name}`).toHaveLength(
    1
  );
  return matches[0].initializer;
}
function declaration(root: ts.Node, name: string) {
  const matches = nodes(root, ts.isVariableDeclaration).filter(
    node => ts.isIdentifier(node.name) && node.name.text === name
  );
  expect(
    matches,
    `Se esperaba exactamente una declaración ${name}`
  ).toHaveLength(1);
  expect(matches[0].initializer).toBeDefined();
  return matches[0].initializer!;
}
function compact(node: ts.Node) {
  return node.getText().replace(/\s+/g, " ").trim();
}
const router = parseSource("../routers.ts");
const snapshot = property(router, "getNetworkSnapshot");
const dashboard = parseSource("../../client/src/pages/admin/TVDashboard.tsx");
const socPanel = parseSource(
  "../../client/src/components/OperationalSocPanel.tsx"
);

function kpiCard(label: string) {
  const cards = nodes(dashboard, ts.isJsxSelfClosingElement).filter(
    node =>
      node.tagName.getText() === "KpiCard" &&
      node.attributes.properties.some(
        attribute =>
          ts.isJsxAttribute(attribute) &&
          attribute.name.getText() === "label" &&
          attribute.initializer &&
          ts.isStringLiteral(attribute.initializer) &&
          attribute.initializer.text === label
      )
  );
  expect(cards, `Tarjeta KPI ${label}`).toHaveLength(1);
  return cards[0];
}
function jsxAttribute(card: ts.JsxSelfClosingElement, name: string) {
  const attributes = card.attributes.properties.filter(
    attribute =>
      ts.isJsxAttribute(attribute) && attribute.name.getText() === name
  );
  expect(attributes).toHaveLength(1);
  return compact(attributes[0]);
}

describe("contratos NOC de router: una fuente de energía medida", () => {
  it("importa el helper NOC y comparte un único instante en las ventanas Bogotá", () => {
    const imports = nodes(snapshot, ts.isCallExpression).filter(
      node => node.expression.kind === ts.SyntaxKind.ImportKeyword
    );
    expect(
      imports.some(node =>
        node.arguments.some(
          argument =>
            ts.isStringLiteral(argument) && argument.text === "./noc/noc-energy"
        )
      )
    ).toBe(true);
    expect(compact(declaration(snapshot, "windows"))).toBe(
      "getNocEnergyWindows(now)"
    );
    expect(compact(declaration(snapshot, "startOfDay"))).toBe("windows.today");
    expect(compact(declaration(snapshot, "startOfMonth"))).toBe(
      "windows.month"
    );
    expect(compact(declaration(snapshot, "startOfWeek"))).toBe("windows.week");
    expect(compact(declaration(snapshot, "earliestEnergyWindow"))).toContain(
      "Math.min(startOfMonth.getTime(), startOfWeek.getTime())"
    );
  });

  it("la consulta común incluye activas y finalizadas que cruzan el corte", () => {
    const query = compact(declaration(snapshot, "energyTransactions"));
    expect(query).toContain("transactions.status");
    expect(query).toContain("'IN_PROGRESS'");
    expect(query).toContain("'COMPLETED'");
    expect(query).toContain("transactions.startTime");
    expect(query).toContain("transactions.endTime");
    expect(query).toContain("earliestEnergyWindow");
    expect(query).toContain("scopedStationIds");
    expect(compact(declaration(snapshot, "activeTxs"))).toMatch(
      /energyTransactions\.filter\(tx => tx\.status === "IN_PROGRESS"\)/
    );
  });

  it("carga muestras de activas y finalizadas que cruzan cualquier ventana, no sólo las iniciadas hoy", () => {
    const ids = compact(declaration(snapshot, "energySampleIds"));
    expect(ids).toContain("energyTransactions.filter");
    expect(ids).toContain('tx.status === "IN_PROGRESS"');
    expect(ids).toContain("Object.values(windows).some");
    expect(ids).toContain(
      "parseUtcTimestamp(tx.startTime).getTime() < from.getTime()"
    );
    expect(ids).toContain(
      "parseUtcTimestamp(tx.endTime).getTime() >= from.getTime()"
    );
    expect(ids).toContain(".map(tx => tx.id)");
  });

  it("la lectura energética en lote está acotada por transacción, EVSE y measurand", () => {
    const text = compact(snapshot);
    expect(text).toContain(
      "inArray(energyMeterValues.transactionId, energySampleIds)"
    );
    expect(text).toContain(
      "row.evseId !== energyTxById.get(row.transactionId)?.evseId"
    );
    expect(text).toContain('row.measurand !== "Energy.Active.Import.Register"');
    expect(text).toContain(
      "samples.push({ timestamp: row.timestamp, energyKwh: row.energyKwh })"
    );
  });

  it("la energía instantánea usa el resolver, las muestras, potencia límite, live y now", () => {
    const calls = nodes(snapshot, ts.isCallExpression).filter(
      node =>
        ts.isIdentifier(node.expression) &&
        node.expression.text === "resolveNocSessionEnergy"
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].arguments.map(compact)).toEqual([
      "tx",
      "energySamplesByTx.get(tx.id) ?? []",
      "energyPowerByTx.get(tx.id)",
      "liveSessionPower.get(tx.id)",
      "now",
    ]);
    expect(compact(declaration(snapshot, "currentEnergyByTx"))).toContain(
      "activeTxs.map"
    );
  });

  it("los tres períodos usan exactamente la misma lista de transacciones y el mismo corte", () => {
    const common = declaration(snapshot, "periodEnergyInput");
    expect(compact(property(common, "transactions"))).toBe(
      "energyTransactions"
    );
    expect(compact(property(common, "samples"))).toBe("energySamplesByTx");
    expect(compact(property(common, "powers"))).toBe("energyPowerByTx");
    expect(compact(property(common, "live"))).toBe("liveSessionPower");
    expect(compact(property(common, "until"))).toBe("now");
    for (const [name, from] of [
      ["todayEnergy", "startOfDay"],
      ["monthEnergy", "startOfMonth"],
      ["weekEnergy", "startOfWeek"],
    ]) {
      const expression = declaration(snapshot, name);
      expect(ts.isCallExpression(expression)).toBe(true);
      if (!ts.isCallExpression(expression))
        throw new Error(`Agregado inválido: ${name}`);
      expect(expression.expression.getText()).toBe("sumNocPeriodEnergy");
      expect(expression.arguments).toHaveLength(1);
      expect(compact(expression.arguments[0])).toContain(
        "...periodEnergyInput"
      );
      expect(compact(property(expression.arguments[0], "from"))).toBe(from);
    }
  });

  it.each([
    ["today", "todayEnergy"],
    ["month", "monthEnergy"],
    ["week", "weekEnergy"],
  ])(
    "publica %s desde el agregado puro, incluidos pendientes",
    (name, result) => {
      const kpis = property(snapshot, "kpis");
      const period = property(kpis, name);
      expect(compact(property(period, "kwh"))).toBe(`${result}.kwh`);
      expect(compact(property(period, "energyPendingSessions"))).toBe(
        `${result}.pendingSessions`
      );
    }
  );

  it("la suma de sesiones activas no vuelve a añadirse a los agregados diarios o mensuales", () => {
    const kpis = property(snapshot, "kpis");
    expect(compact(property(kpis, "activeSessionsKwh"))).toContain(
      "currentEnergyByTx.values()"
    );
    expect(compact(property(kpis, "energyPendingSessions"))).toContain(
      "energy.kwh === null"
    );
    for (const name of ["today", "month", "week"]) {
      const kwh = compact(property(property(kpis, name), "kwh"));
      expect(kwh).not.toMatch(
        /activeSessions|currentEnergyByTx|liveSession|\+/
      );
    }
  });

  it("preserva null en la sesión y publica fuente; no deriva kWh de potencia ni SOC", () => {
    expect(compact(declaration(snapshot, "energyResolution"))).toBe(
      "currentEnergyByTx.get(tx.id)"
    );
    expect(compact(declaration(snapshot, "currentKwh"))).toBe(
      "energyResolution?.kwh ?? null"
    );
    expect(compact(property(snapshot, "energySource"))).toBe(
      'energyResolution?.source ?? "unavailable"'
    );
    const consumed = nodes(snapshot, ts.isPropertyAssignment).filter(
      node =>
        propertyName(node) === "kwhConsumed" &&
        compact(node.initializer).includes("currentKwh")
    );
    expect(consumed).toHaveLength(1);
    expect(compact(consumed[0].initializer)).toBe(
      "currentKwh === null ? null : currentKwh.toFixed(4)"
    );
  });
});

describe("contratos NOC de UI: energía pendiente distinta de cero", () => {
  it.each([
    ["Hoy kWh", "today"],
    ["Mes kWh", "month"],
  ])(
    "la tarjeta %s muestra agregado y pendientes del mismo período",
    (label, name) => {
      const card = kpiCard(label);
      expect(jsxAttribute(card, "value")).toContain(`fmtKwh(kpis.${name}.kwh)`);
      expect(jsxAttribute(card, "value")).toContain('"—"');
      expect(jsxAttribute(card, "sub")).toContain(
        `kpis?.${name}.energyPendingSessions`
      );
      expect(jsxAttribute(card, "sub")).toContain("datos pendientes");
      expect(jsxAttribute(card, "sub")).toContain("Bogotá");
      expect(compact(card)).not.toContain("activeSessionsKwh");
    }
  );

  it("Cargando muestra energía activa y pendientes, separada de los períodos", () => {
    const card = kpiCard("Cargando");
    expect(jsxAttribute(card, "sub")).toContain("activeSessionsKwh");
    expect(jsxAttribute(card, "sub")).toContain("energyPendingSessions");
    expect(jsxAttribute(card, "sub")).toContain("pendiente");
    expect(compact(card)).not.toMatch(/today\.kwh|month\.kwh/);
  });

  it("las sesiones llegan al panel SOC sin reconstruir kWh localmente", () => {
    const panel = nodes(dashboard, ts.isJsxSelfClosingElement).find(
      node => node.tagName.getText() === "OperationalSocPanel"
    );
    expect(panel).toBeDefined();
    expect(jsxAttribute(panel!, "session")).toContain("e.currentTx");
    expect(compact(declaration(socPanel, "currentKwh"))).toBe(
      "parseNumber(session.currentKwh)"
    );
    const output = nodes(socPanel, ts.isConditionalExpression).filter(
      node => node.condition.getText() === "hasEnergyReading"
    );
    expect(output).toHaveLength(1);
    expect(compact(output[0].whenTrue)).toContain("currentKwh.toFixed(2)");
    expect(compact(output[0].whenFalse)).toBe('"Energía pendiente"');
  });

  // Ejecuta únicamente la expresión pura real hasEnergyReading extraída del
  // AST. Nunca se evalúa el componente ni el módulo completo ni una mutación.
  it.each([
    [null, false],
    [undefined, false],
    ["", false],
    ["   ", false],
    [NaN, false],
    [Infinity, false],
    [-1, false],
    ["NaN", false],
    ["-1", false],
    [0, true],
    ["0", true],
    ["0.0000", true],
    [1.5, true],
    ["1.5000", true],
  ])(
    "la comprobación de disponibilidad para currentKwh=%s devuelve %s",
    (value, expected) => {
      const expression = declaration(socPanel, "hasEnergyReading").getText();
      const code = ts.transpileModule(
        `const session = input; return (${expression});`,
        {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.None,
          },
        }
      ).outputText;
      const hasEnergyReading = new Function("input", code) as (session: {
        currentKwh: unknown;
      }) => boolean;
      expect(hasEnergyReading({ currentKwh: value })).toBe(expected);
    }
  );
});
