import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';

const start = readFileSync(new URL('./StartCharge.tsx', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../../components/AIChat.tsx', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('StartCharge.tsx', start, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function variable(name: string) {
  let found: ts.VariableDeclaration | undefined;
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(parsed) === name) found = node;
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  expect(found, name).toBeDefined();
  return found!.initializer!.getText(parsed);
}
function normalize(text: string) { return text.replace(/\s+/g, ' ').trim(); }

describe('StartCharge: barra inferior sin cambios de negocio', () => {
  it('mantiene íntegro el payload y la selección física del inicio', () => {
    expect(normalize(variable('handleStartCharge'))).toBe(normalize(`async () => {
      if (!stationQuery.data || selectedConnector === null || selectedEvseId === null) return;
      setIsStarting(true);
      startChargeMutation.mutate({
        stationId: stationQuery.data.station.id,
        connectorId: selectedConnector,
        evseId: selectedEvseId,
        chargeMode,
        targetValue: chargeMode === "full_charge" ? 100 : targetValue,
      });
    }`));
  });
  it('conserva el bloqueo por saldo, reserva, inicio pendiente y estimación cargando', () => {
    const primary = start.slice(start.indexOf('data-start-charge-primary'), start.indexOf('data-start-charge-primary') + 850);
    expect(primary).toContain('onClick={handleStartCharge}');
    expect(primary).toMatch(/disabled=\{\s*isStarting\s*\|\|\s*!estimateQuery\.data\?\.hasSufficientBalance\s*\|\|\s*estimateQuery\.data\?\.reservationProtection\?\.status === "BLOCKED"\s*\|\|\s*estimateQuery\.isLoading\s*\}/);
  });
  it('mantiene error y reintento, y la navegación al monitor de espera', () => {
    const mutation = variable('startChargeMutation');
    expect(mutation).toContain('toast.error("Error al iniciar carga"');
    expect(mutation).toContain('setIsStarting(false)');
    expect(mutation).toContain('setLocation(`/charging-waiting?stationId=${stationQuery.data?.station.id}&connectorId=${selectedConnector}`)');
  });
  it('presenta una sola acción primaria sin duplicar el inicio', () => {
    expect(start.match(/data-start-charge-primary/g)).toHaveLength(1);
    expect(start.match(/onClick=\{handleStartCharge\}/g)).toHaveLength(1);
    expect(start.match(/<StartChargeActionBar>/g)).toHaveLength(1);
    expect(start.match(/<\/StartChargeActionBar>/g)).toHaveLength(1);
  });
  it('sólo monta la barra durante opciones de carga', () => {
    const options = start.slice(start.indexOf('{/* Step 3: Charge Options */}'));
    expect(options).toContain('step === "charge_options" && stationQuery.data');
    expect(options).toContain('<StartChargeActionBar>');
    expect(start.slice(0, start.indexOf('{/* Step 3: Charge Options */}'))).not.toContain('<StartChargeActionBar>');
  });
  it('reserva en el documento la altura real de la barra y un margen', () => {
    expect(start).toContain('pb-[calc(var(--evgreen-start-charge-actionbar-height,6rem)+1.5rem)]');
    expect(start).toContain('step === "charge_options" ?');
  });
  it('mantiene el regreso al selector y la limpieza de la selección', () => {
    const back = start.slice(start.indexOf('data-start-charge-back'), start.indexOf('data-start-charge-back') + 350);
    expect(back).toContain('setStep("select_connector")');
    expect(back).toContain('setSelectedConnector(null)');
  });
  it('expone el inicio pendiente a tecnologías asistivas', () => {
    expect(start).toContain('aria-busy={isStarting}');
    expect(start).toContain('Iniciando...');
  });
  it('compacta el encabezado móvil y aprovecha el ancho tablet', () => {
    expect(start).toContain('max-w-2xl');
    expect(start).toContain('pt-3 text-center sm:pb-4 sm:pt-8');
    expect(start).toContain('sm:h-16 sm:w-16');
  });
  it('separa el asistente sólo en la ruta de inicio y conserva los otros offsets', () => {
    expect(chat).toContain('currentLocation === "/start-charge"');
    expect(chat).toContain('top-[max(1rem,env(safe-area-inset-top))] bottom-auto');
    expect(chat).toContain(': "bottom-24 sm:bottom-6"');
    expect(chat).toContain('currentLocation === "/support" || currentLocation === "/assistant"');
  });
  it('no introduce errores sintácticos en la pantalla ni en el asistente', () => {
    for (const [fileName, content] of [['StartCharge.tsx', start], ['AIChat.tsx', chat]]) {
      const result = ts.transpileModule(content, { fileName, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } });
      expect(result.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error), fileName).toEqual([]);
    }
  });
});
