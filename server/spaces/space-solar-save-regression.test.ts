import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { crowdfundingProjects, spaceSubmissions } from '../../drizzle/schema';
import type { TrpcContext } from '../_core/context';
import * as trafficProjection from '../../shared/space-traffic-financial-projection';
import { resolveSpaceCommercialDistribution } from '../../shared/space-commercial-distribution';

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(), settings: vi.fn(), allyPdf: vi.fn(), investorPdf: vi.fn(),
  put: vi.fn(), get: vi.fn(),
}));
vi.mock('../db', () => ({ getDb: mocks.getDb, getPlatformSettings: mocks.settings }));
vi.mock('../storage', () => ({ storagePut: mocks.put, storageGet: mocks.get }));
vi.mock('./ally-space-pdf-service', () => ({ generateAllySpacePdf: mocks.allyPdf }));
vi.mock('./prospecto-pdf-service', () => ({ generateProspectoPdf: mocks.investorPdf }));
import { spacesRouter } from './spaces-router';

const SPACE_ID = 240001;
const PROJECT_ID = 300001;
const inheritedShares = { allySharePercent: 10, investorSharePercent: 60, evgreenSharePercent: 40 };

// Captura del formulario, no conexión a SPE-2026-0128 ni fixture persistido.
// Orden: factura, ahorro, energía/consumo, cuota, factura inicial, factura posterior,
// ahorro acumulado, rendimiento solar, plazo, IPC, vida, kWp, kWh, autoconsumo,
// exportación y tarifa. 104.47 es indicador técnico, NO porcentaje de ahorro.
const capturedSolar = {
  solarProgramCurrentBillCop: 6867000,
  solarProgramSavingsCoveragePercent: 94.32,
  solarProgramEnergyOffsetPercent: 104.47,
  solarProgramMonthlyFinancingPaymentCop: 6334912,
  solarProgramInitialMonthlySolarBillCop: 1389876.62,
  solarProgramPostAgreementMonthlySolarBillCop: 873264.17,
  solarProgramTotalEnergySavingsCop: 1459312172.03,
  solarProgramAnnualReturnPercent: 18.24,
  solarProgramAgreementYears: 6,
  solarProgramAnnualCpiPercent: 3,
  solarProgramUsefulLifeYears: 30,
  solarSystemPowerKwp: 67.2,
  solarAnnualGenerationKwh: 78976,
  solarSelfConsumptionPercent: 68.87,
  solarExportPercent: 31.13,
  solarGridTariffCopPerKwh: 1090,
};
const importedSolar = {
  allySolarOpenSolarProjectId: 'isolated-solar-reference',
  allySolarOpenSolarProjectTitle: 'Diseño solar precargado en memoria',
  allySolarOpenSolarAnnualConsumptionKwh: 75600,
  allySolarOpenSolarProjectImportedAt: '2026-11-20 12:00:00',
  solarOfferPdfUrl: 'https://example.invalid/solar-preload.pdf',
  solarOfferPdfKey: 'isolated/solar-preload.pdf',
  solarOfferPdfName: 'precarga.pdf',
};

type Row = Record<string, any>;
type Write = { table: string; values: Row; inTransaction: boolean };

function context(): TrpcContext {
  return {
    user: { id: 9, role: 'admin', openId: 'isolated-solar-test', name: 'Mock admin' },
    req: { headers: {}, protocol: 'https', socket: {} }, res: {},
  } as TrpcContext;
}

/** Emula el límite de la columna DESTINO, no el límite mayor de Espacios. */
function assertRoiFitsColumn(table: any, values: Row) {
  if (values.estimatedRoiPercent === undefined || values.estimatedRoiPercent === null) return;
  const column = table.estimatedRoiPercent;
  if (!column) throw new Error(`Unexpected ROI destination: ${getTableName(table)}`);
  const sqlType = column.getSQLType();
  const shape = /decimal\((\d+)\s*,\s*(\d+)\)/i.exec(sqlType);
  if (!shape) throw new Error(`Unsupported in-memory SQL shape: ${sqlType}`);
  const precision = Number(shape[1]);
  const scale = Number(shape[2]);
  const max = (10 ** (precision - scale)) - (10 ** -scale);
  const rounded = Number(Number(values.estimatedRoiPercent).toFixed(scale));
  if (!Number.isFinite(rounded) || Math.abs(rounded) > max) {
    const query = `update \`${getTableName(table)}\` set \`${column.name}\` = ? where id = ?`;
    throw Object.assign(new Error(`Failed query: ${query}\nparams: ${values.estimatedRoiPercent},${PROJECT_ID}\nOut of range value for column '${column.name}'`), {
      code: 'ER_WARN_DATA_OUT_OF_RANGE', errno: 1264, sql: query,
    });
  }
}

function memoryDb(spaceOverrides: Row = {}, projectOverrides: Row = {}) {
  const space: Row = {
    id: SPACE_ID, code: 'SPE-2026-0128', spaceName: 'Espacio solar aislado',
    spaceType: 'gas_station', city: 'Bogotá', address: 'Dirección ficticia',
    spaceStatus: 'approved', crowdfundingProjectId: PROJECT_ID,
    estimatedInvestmentCop: 190, estimatedPowerKw: 240, estimatedChargerCount: 2,
    estimatedDailyVehicles: 500, estimatedEvPercent: 10, is24Hours: 1,
    operatingHoursStart: null, operatingHoursEnd: null,
    hasSolarPanels: 0, solarCoveragePercent: '0.00', solarEnergyCostPerKwh: null,
    solarProgramEnabled: 0, allySharePercent: null, investorSharePercent: null,
    evgreenSharePercent: null, estimatedRoiPercent: null, estimatedPaybackMonths: null,
    financialProjectionUpdatedAt: '2026-11-01 00:00:00', financialProjectionUpdatedBy: 7,
    ...importedSolar, ...spaceOverrides,
  };
  const project: Row = {
    id: PROJECT_ID, spaceSubmissionId: SPACE_ID, status: 'DRAFT', targetAmount: 190,
    totalPowerKw: 240, chargerCount: 2, estimatedRoiPercent: null,
    estimatedPaybackMonths: null, financialProjectionScenario: 'REALISTIC',
    financialProjectionUpdatedAt: '2026-11-01 00:00:00', financialProjectionUpdatedBy: 7,
    // As in the existing router test, only inherited assumptions are required.
    // A sentinel proves that a solar-only save does not replace the financial JSON.
    financialProjectionSnapshot: {
      selectedScenario: 'REALISTIC',
      assumptions: { hostSharePercent: 10, investorSharePercent: 60, evgreenSharePercent: 40 },
      preservedAudit: 'existing-financial-snapshot-must-not-be-recalculated',
    },
    ...projectOverrides,
  };
  const writes: Write[] = [];
  const attempts: Write[] = [];
  const controls: { failNextUpdate?: Error } = {};
  let inTransaction = false;
  const rows = (table: any): Row[] => {
    switch (getTableName(table)) {
      case 'space_submissions': return [space];
      case 'crowdfunding_projects': return [project];
      case 'space_photos': return [];
      default: throw new Error(`Unexpected in-memory SELECT: ${getTableName(table)}`);
    }
  };
  const db: any = {
    select: vi.fn(() => ({ from: (table: any) => {
      const query: any = {
        where: () => query, orderBy: () => query,
        limit: async () => structuredClone(rows(table)),
        then: (resolve: any, reject: any) => Promise.resolve(structuredClone(rows(table))).then(resolve, reject),
      };
      return query;
    } })),
    update: vi.fn((table: any) => ({ set: (values: Row) => ({ where: async () => {
      const write = { table: getTableName(table), values: structuredClone(values), inTransaction };
      attempts.push(write);
      if (controls.failNextUpdate) {
        const error = controls.failNextUpdate;
        delete controls.failNextUpdate;
        throw error;
      }
      assertRoiFitsColumn(table, values);
      writes.push(write);
      Object.assign(rows(table)[0], structuredClone(values));
      return [{ affectedRows: 1 }];
    } }) })),
    insert: vi.fn((table: any) => ({ values: async (values: Row) => {
      const write = { table: getTableName(table), values: structuredClone(values), inTransaction };
      attempts.push(write); writes.push(write);
      return [{ insertId: 1 }];
    } })),
  };
  db.transaction = vi.fn(async (callback: (tx: any) => Promise<unknown>) => {
    const beforeSpace = structuredClone(space);
    const beforeProject = structuredClone(project);
    const beforeWrites = writes.length;
    inTransaction = true;
    try { return await callback(db); }
    catch (error) {
      for (const key of Object.keys(space)) delete space[key];
      for (const key of Object.keys(project)) delete project[key];
      Object.assign(space, beforeSpace); Object.assign(project, beforeProject);
      writes.length = beforeWrites;
      throw error;
    }
    finally { inTransaction = false; }
  });
  return { db, space, project, writes, attempts, controls };
}

type State = ReturnType<typeof memoryDb>;
let projectionSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  // Deliberately supports the real settings shape; no assumptions about source.
  mocks.settings.mockResolvedValue({
    precioVentaDefault: 1800, costoEnergiaRed: 850, eficienciaCargaDc: 92,
    hostSharePercent: 10,
  });
  mocks.allyPdf.mockResolvedValue(Buffer.from('%PDF-mock'));
  mocks.investorPdf.mockResolvedValue(Buffer.from('%PDF-mock'));
  mocks.put.mockResolvedValue({ url: 'https://example.invalid/mock.pdf' });
  mocks.get.mockResolvedValue({ url: 'https://example.invalid/mock.pdf' });
  projectionSpy = vi.spyOn(trafficProjection, 'buildSpaceTrafficProjection');
});

function expectNoFinancialRecalculation(state: State, before: Row) {
  expect(projectionSpy).not.toHaveBeenCalled();
  expect(state.project.financialProjectionSnapshot).toEqual(before.financialProjectionSnapshot);
  expect(state.project.financialProjectionScenario).toBe(before.financialProjectionScenario);
  expect(state.project.financialProjectionUpdatedAt).toBe(before.financialProjectionUpdatedAt);
  expect(state.space.estimatedRoiPercent).toBeNull();
  expect(state.project.estimatedRoiPercent).toBeNull();
  for (const { values } of state.writes) {
    expect(values).not.toHaveProperty('financialProjectionSnapshot');
    expect(values).not.toHaveProperty('financialProjectionScenario');
    expect(values).not.toHaveProperty('financialProjectionUpdatedAt');
    expect(values).not.toHaveProperty('financialProjectionUpdatedBy');
    // Explicit null for a destination summary is harmless; a newly computed ROI is not.
    if ('estimatedRoiPercent' in values) expect(values.estimatedRoiPercent).toBeNull();
    if ('estimatedPaybackMonths' in values) expect(values.estimatedPaybackMonths).toBeNull();
  }
  expect(state.space.hasSolarPanels).toBe(0);
  expect(state.space.estimatedInvestmentCop).toBe(190);
  expect(state.project.targetAmount).toBe(190);
  // If the router materializes inherited shares, source may legitimately become SPACE.
  for (const [field, expected] of Object.entries(inheritedShares)) {
    if (state.space[field] !== null) expect(Number(state.space[field])).toBe(expected);
  }
  expect(mocks.put).not.toHaveBeenCalled();
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.allyPdf).not.toHaveBeenCalled();
  expect(mocks.investorPdf).not.toHaveBeenCalled();
}

function expectCapturedSolar(space: Row, normalized: boolean) {
  const moneyFields = new Set([
    'solarProgramMonthlyFinancingPaymentCop', 'solarProgramInitialMonthlySolarBillCop',
    'solarProgramPostAgreementMonthlySolarBillCop', 'solarProgramTotalEnergySavingsCop',
  ]);
  for (const [field, value] of Object.entries(capturedSolar)) {
    expect(Number(space[field]), field).toBe(normalized && moneyFields.has(field) ? Math.round(value) : value);
  }
  expect(space).toMatchObject(importedSolar);
}

function expectOneAtomicFinancialWrite(state: State) {
  const spaceFinancial = state.writes.filter(write => write.table === 'space_submissions' && 'estimatedRoiPercent' in write.values);
  const projectFinancial = state.writes.filter(write => write.table === 'crowdfunding_projects' && (
    'financialProjectionSnapshot' in write.values || 'estimatedRoiPercent' in write.values || 'estimatedPaybackMonths' in write.values
  ));
  expect(spaceFinancial).toHaveLength(1);
  expect(projectFinancial).toHaveLength(1);
  expect(spaceFinancial[0].inTransaction).toBe(true);
  expect(projectFinancial[0].inTransaction).toBe(true);
  expect(projectFinancial[0].values).toHaveProperty('financialProjectionSnapshot');
  expect(projectFinancial[0].values).toHaveProperty('estimatedRoiPercent');
  expect(state.db.transaction).toHaveBeenCalledTimes(1);
}

describe('updateSpace: regresión de guardado solar SPE-2026-0128, sólo memoria', () => {
  it('el mock reproduce los destinos DECIMAL(7,2) y DECIMAL(5,2), no acepta ROI 99999.99 en crowdfunding', async () => {
    expect(spaceSubmissions.estimatedRoiPercent.getSQLType()).toMatch(/decimal\(7,\s*2\)/i);
    expect(crowdfundingProjects.estimatedRoiPercent.getSQLType()).toMatch(/decimal\(5,\s*2\)/i);
    const state = memoryDb();
    await state.db.update(spaceSubmissions).set({ estimatedRoiPercent: '99999.99' }).where();
    await state.db.update(crowdfundingProjects).set({ estimatedRoiPercent: '999.99' }).where();
    await expect(state.db.update(crowdfundingProjects).set({ estimatedRoiPercent: '99999.99' }).where()).rejects.toMatchObject({ code: 'ER_WARN_DATA_OUT_OF_RANGE', errno: 1264 });
    await state.db.update(crowdfundingProjects).set({ estimatedRoiPercent: null }).where();
    expect(state.project.estimatedRoiPercent).toBeNull();
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it('PASS al guardar la captura solar activa y 10/60/40 heredados: sin nuevo ROI ni snapshot financiero', async () => {
    const state = memoryDb();
    const before = structuredClone(state.project);
    mocks.getDb.mockResolvedValue(state.db);
    await expect(spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, ...inheritedShares, solarProgramEnabled: true, ...capturedSolar,
    })).resolves.toMatchObject({ success: true });
    expect(state.space.solarProgramEnabled).toBe(1);
    expectCapturedSolar(state.space, true);
    expectNoFinancialRecalculation(state, before);
  });

  it('PASS al guardar la misma precarga inactiva: conserva diseño y cifras sin recalcular carga EV', async () => {
    const state = memoryDb();
    const before = structuredClone(state.project);
    mocks.getDb.mockResolvedValue(state.db);
    await expect(spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, ...inheritedShares, solarProgramEnabled: false, ...capturedSolar,
    })).resolves.toMatchObject({ success: true });
    expect(state.space.solarProgramEnabled).toBe(0);
    expectCapturedSolar(state.space, false);
    expectNoFinancialRecalculation(state, before);
  });

  it('shares NULL y snapshot NULL: el default gas_station 10/60/40 tampoco es un cambio efectivo', async () => {
    const state = memoryDb({}, { financialProjectionSnapshot: null });
    expect(resolveSpaceCommercialDistribution(state.space, state.project)).toEqual({ ...inheritedShares, source: 'DEFAULT' });
    const before = structuredClone(state.project);
    mocks.getDb.mockResolvedValue(state.db);
    await expect(spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, ...inheritedShares, solarProgramEnabled: false, ...capturedSolar,
    })).resolves.toMatchObject({ success: true });
    expectCapturedSolar(state.space, false);
    expectNoFinancialRecalculation(state, before);
  });

  it.each([0, 1])('preserva la precarga ya guardada al editar sólo un nombre (solarProgramEnabled=%i)', async (enabled) => {
    const persistedSolar = Object.fromEntries(Object.entries(capturedSolar).map(([key, value]) => [
      key, ['solarProgramInitialMonthlySolarBillCop', 'solarProgramPostAgreementMonthlySolarBillCop', 'solarProgramTotalEnergySavingsCop'].includes(key) ? Math.round(value) : value,
    ]));
    const state = memoryDb({ ...persistedSolar, solarProgramEnabled: enabled });
    const before = structuredClone(state.project);
    mocks.getDb.mockResolvedValue(state.db);
    await expect(spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, ...inheritedShares, spaceName: 'Nombre editado sin cambiar reparto',
    })).resolves.toMatchObject({ success: true });
    expect(state.space.solarProgramEnabled).toBe(enabled);
    expectCapturedSolar(state.space, true);
    expectNoFinancialRecalculation(state, before);
  });

  it.each([0, 1])('el horario %i reenviado como booleano no provoca un recálculo solar ajeno', async (is24Hours) => {
    const state = memoryDb({ is24Hours });
    const before = structuredClone(state.project);
    mocks.getDb.mockResolvedValue(state.db);
    await spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, ...inheritedShares, is24Hours: Boolean(is24Hours),
      solarProgramEnabled: true, ...capturedSolar,
    });
    expectNoFinancialRecalculation(state, before);
  });

  it('el formulario completo con cifras sin cambios conserva ROI/payback existentes de ambos destinos', async () => {
    const state = memoryDb({ estimatedRoiPercent: '45.00', estimatedPaybackMonths: 50 }, {
      estimatedRoiPercent: '40.00', estimatedPaybackMonths: 48,
    });
    const before = structuredClone(state.project);
    mocks.getDb.mockResolvedValue(state.db);
    await spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, ...inheritedShares, is24Hours: true, hasSolarPanels: false,
      estimatedInvestmentCop: 190, estimatedPowerKw: 240, estimatedChargerCount: 2,
      estimatedDailyVehicles: 500, estimatedEvPercent: 10,
      estimatedRoiPercent: 45, estimatedPaybackMonths: 50,
      solarProgramEnabled: true, ...capturedSolar,
    });
    expect(projectionSpy).not.toHaveBeenCalled();
    expect(state.project.financialProjectionSnapshot).toEqual(before.financialProjectionSnapshot);
    expect(state.project.estimatedRoiPercent).toBe('40.00');
    expect(state.project.estimatedPaybackMonths).toBe(48);
    expect(state.space.financialProjectionUpdatedAt).toBe('2026-11-01 00:00:00');
    for (const write of state.writes.filter(write => write.table === 'crowdfunding_projects')) {
      expect(write.values).not.toHaveProperty('estimatedRoiPercent');
      expect(write.values).not.toHaveProperty('estimatedPaybackMonths');
      expect(write.values).not.toHaveProperty('financialProjectionUpdatedAt');
    }
  });

  it('cambio real 65/35 con CAPEX 190: guarda ROI real en JSON y null en resumen pequeño, jamás un cap inventado', async () => {
    const state = memoryDb();
    mocks.getDb.mockResolvedValue(state.db);
    const result = await spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, allySharePercent: 10, investorSharePercent: 65, evgreenSharePercent: 35,
    });
    expect(result).toMatchObject({ success: true, warnings: [expect.stringMatching(/ROI|inversión/i)] });
    const snapshot = state.project.financialProjectionSnapshot;
    expect(snapshot.assumptions).toMatchObject({ investmentCop: 190, hostSharePercent: 10, investorSharePercent: 65, evgreenSharePercent: 35 });
    const selected = snapshot.scenarios[snapshot.selectedScenario];
    expect(selected.roiAnnualPercent).toBeGreaterThan(99999.99);
    expect(selected.roiAnnualPercent).toBeCloseTo((selected.investorAnnualCashflow / 190) * 100, 2);
    expect(selected.roiAnnualPercent).not.toBe(99999.99);
    expect(state.project.estimatedRoiPercent).toBeNull();
    expect(state.space.estimatedRoiPercent).toBeNull();
    expect(projectionSpy).toHaveBeenCalledTimes(1);
    expect(state.db.transaction).toHaveBeenCalled();
    expect(state.space).toMatchObject({ investorSharePercent: '65.00', evgreenSharePercent: '35.00' });
    for (const write of state.writes) {
      if ('estimatedRoiPercent' in write.values) expect(write.values.estimatedRoiPercent).toBeNull();
    }
    expectOneAtomicFinancialWrite(state);
  });

  it('cambio real 65/35 con inversión 190000000: snapshot y ambas columnas mantienen ROI coherente no NULL', async () => {
    const state = memoryDb({ estimatedInvestmentCop: 190000000 }, { targetAmount: 190000000 });
    mocks.getDb.mockResolvedValue(state.db);
    await expect(spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, allySharePercent: 10, investorSharePercent: 65, evgreenSharePercent: 35,
    })).resolves.toMatchObject({ success: true });
    const snapshot = state.project.financialProjectionSnapshot;
    expect(snapshot.assumptions).toMatchObject({ investmentCop: 190000000, hostSharePercent: 10, investorSharePercent: 65, evgreenSharePercent: 35 });
    const selected = snapshot.scenarios[snapshot.selectedScenario];
    expect(selected.roiAnnualPercent).toBeGreaterThan(0);
    expect(selected.roiAnnualPercent).toBeLessThanOrEqual(999.99);
    expect(selected.roiAnnualPercent).toBeCloseTo((selected.investorAnnualCashflow / 190000000) * 100, 2);
    expect(state.project.estimatedRoiPercent).not.toBeNull();
    expect(state.space.estimatedRoiPercent).not.toBeNull();
    expect(Number(state.project.estimatedRoiPercent)).toBeCloseTo(selected.roiAnnualPercent, 2);
    expect(Number(state.space.estimatedRoiPercent)).toBeCloseTo(selected.roiAnnualPercent, 2);
    expect(projectionSpy).toHaveBeenCalledTimes(1);
    expectOneAtomicFinancialWrite(state);
  });

  it.each([
    ['inversión', { estimatedInvestmentCop: 250000000 }, { investmentCop: 250000000 }],
    ['flujo', { estimatedDailyVehicles: 600 }, { estimatedDailyVehicles: 600 }],
    ['solar de la electrolinera', { hasSolarPanels: true, solarCoveragePercent: 40, solarEnergyCostPerKwh: 300 }, { hasSolarPanels: true, solarCoveragePercent: 40, solarEnergyCostPerKwh: 300, solarCostApplied: true }],
  ])('un cambio real de %s preserva OPTIMISTIC y escribe finanzas exactamente una vez, en tx', async (_label, patch, assumptions) => {
    const state = memoryDb({ estimatedInvestmentCop: 190000000 }, {
      targetAmount: 190000000, financialProjectionScenario: 'OPTIMISTIC',
      financialProjectionSnapshot: {
        selectedScenario: 'OPTIMISTIC',
        assumptions: { hostSharePercent: 10, investorSharePercent: 60, evgreenSharePercent: 40 },
      },
    });
    mocks.getDb.mockResolvedValue(state.db);
    await expect(spacesRouter.createCaller(context()).admin.updateSpace({ id: SPACE_ID, ...patch })).resolves.toMatchObject({ success: true });
    const snapshot = state.project.financialProjectionSnapshot;
    expect(snapshot.selectedScenario).toBe('OPTIMISTIC');
    expect(state.project.financialProjectionScenario).toBe('OPTIMISTIC');
    expect(snapshot.assumptions).toMatchObject({ ...assumptions, hostSharePercent: 10, investorSharePercent: 60, evgreenSharePercent: 40 });
    const selected = snapshot.scenarios.OPTIMISTIC;
    expect(selected.roiAnnualPercent).toBeGreaterThan(0);
    expect(selected.roiAnnualPercent).toBeCloseTo((selected.investorAnnualCashflow / snapshot.assumptions.investmentCop) * 100, 2);
    expect(state.project.estimatedRoiPercent).not.toBeNull();
    expect(Number(state.project.estimatedRoiPercent)).toBeCloseTo(selected.roiAnnualPercent, 2);
    expect(Number(state.space.estimatedRoiPercent)).toBeCloseTo(selected.roiAnnualPercent, 2);
    expect(projectionSpy).toHaveBeenCalledTimes(1);
    expectOneAtomicFinancialWrite(state);
  });

  it('un fallo SQL simulado devuelve error controlado sin exponer query, parámetros ni datos del registro', async () => {
    const state = memoryDb();
    const secret = 'SQL_PRIVATE_PARAMETER_SENTINEL';
    state.controls.failNextUpdate = Object.assign(new Error(
      `Failed query: update \`space_submissions\` set \`solar_program_enabled\` = ? where id = ?\nparams: ${secret},${SPACE_ID}`,
    ), { code: 'ER_WARN_DATA_OUT_OF_RANGE', errno: 1264 });
    mocks.getDb.mockResolvedValue(state.db);
    const error = await spacesRouter.createCaller(context()).admin.updateSpace({
      id: SPACE_ID, solarProgramEnabled: false,
    }).then(() => null, (failure: unknown) => failure);
    expect(error).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
    expect((error as Error).message).not.toMatch(/Failed query|update\s+`|params:|SQL_PRIVATE_PARAMETER_SENTINEL|240001/i);
    expect(state.writes).toHaveLength(0);
    expect(state.space.solarProgramEnabled).toBe(0);
  });
});
