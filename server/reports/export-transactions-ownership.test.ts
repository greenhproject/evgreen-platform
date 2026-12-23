import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

const captured = vi.hoisted(() => ({ text: [] as any[], tables: [] as any[] }));
vi.mock("jspdf", async importOriginal => {
  const actual = await importOriginal<typeof import("jspdf")>();
  return { ...actual, jsPDF: function(options: any) {
    const doc = new actual.jsPDF(options);
    const text = doc.text;
    doc.text = function(...args: any[]) {
      captured.text.push(args[0]);
      return (text as any).apply(doc, args);
    } as typeof doc.text;
    return doc;
  } };
});
vi.mock("jspdf-autotable", async importOriginal => {
  const actual = await importOriginal<typeof import("jspdf-autotable")>();
  return { ...actual, default: (doc: any, options: any) => {
    captured.tables.push(options);
    return actual.default(doc, options);
  } };
});

import { exportInvestorShare, exportInvestorShareTotal, generateExcelReport, generatePDFReport } from "./export-transactions";

const row = (changes: Record<string, any> = {}) => ({ id: 100, stationId: 8, stationName: "Estación histórica", startTime: "2026-12-23T12:00:00Z", kwhConsumed: "1", totalCost: "1000", investorShare: "123", status: "COMPLETED", ...changes });
const options = { investorName: "Propietario anterior", investorPercentage: 99, platformFeePercentage: 1 };
const compact = (value: string) => value.replace(/\s/g, "");
const sheet = (buffer: Buffer, name: string) => XLSX.utils.sheet_to_json<any[]>(XLSX.read(buffer, { type: "buffer" }).Sheets[name], { header: 1 });

beforeEach(() => { captured.text = []; captured.tables = []; });

describe("importes históricos en la exportación del inversionista", () => {
  it("mantiene la fórmula anterior en estaciones nunca reasignadas aunque haya investorShare", () => {
    expect(exportInvestorShare(row(), 70)).toBe(700);
    const rows = [row({ totalCost: "0.10" }), row({ totalCost: "0.20" })];
    expect(exportInvestorShareTotal(rows, 70)).toBe((0.10 + 0.20) * .70);
  });
  it.each([0, 25, 123])("conserva el importe registrado %s, sin aplicar el porcentaje actual", share => {
    expect(exportInvestorShare(row({ ownershipTransferred: true, historicalInvestorShare: share }), 99)).toBe(share);
  });
  it("combina el importe histórico con la fórmula agregada legacy sin redondear", () => {
    expect(exportInvestorShareTotal([row({ ownershipTransferred: true, historicalInvestorShare: 123 }), row()], 70)).toBe(823);
  });
  it("Excel conserva el importe y etiqueta histórica tanto en resumen como en detalle", () => {
    const buffer = generateExcelReport([row({ ownershipTransferred: true, historicalInvestorShare: 25 })], options);
    const summary = sheet(buffer, "Resumen");
    const detail = sheet(buffer, "Transacciones");
    expect(compact(summary.find(record => record[0]?.includes("Participación inversionista"))![1])).toBe("$25");
    expect(detail[0][5]).toContain("registrada");
    expect(compact(detail[1][5])).toBe("$25");
  });
  it("Excel no elimina cero ni incluye una sesión pendiente en el resumen financiero", () => {
    const buffer = generateExcelReport([row({ ownershipTransferred: true, historicalInvestorShare: 0 }), row({ id: 101, status: "PENDING", ownershipTransferred: true, historicalInvestorShare: 500 })], options);
    const summary = sheet(buffer, "Resumen");
    expect(compact(summary.find(record => record[0]?.includes("Participación inversionista"))![1])).toBe("$0");
    expect(compact(sheet(buffer, "Transacciones")[1][5])).toBe("$0");
  });
  it("Excel sin historial mantiene sus etiquetas e importes anteriores", () => {
    const buffer = generateExcelReport([row()], options);
    expect(sheet(buffer, "Transacciones")[0][5]).toBe("Mi Parte 99% (COP)");
    expect(compact(sheet(buffer, "Transacciones")[1][5])).toBe("$990");
  });
  it.each([0, 123])("PDF real conserva %s en resumen y tabla sin recalcular al 99%%", share => {
    const buffer = generatePDFReport([row({ ownershipTransferred: true, historicalInvestorShare: share })], options);
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(captured.text).toContain("Mi Participación registrada");
    expect(captured.text.filter(value => typeof value === "string").map(compact)).toContain(`$${share}`);
    expect(compact(captured.tables[0].body[0][5])).toBe(`$${share}`);
  });
  it("PDF sin historial conserva el porcentaje y la fórmula anteriores", () => {
    generatePDFReport([row()], options);
    expect(captured.text).toContain("Mi Participación (99%)");
    expect(compact(captured.tables[0].body[0][5])).toBe("$990");
  });
});
