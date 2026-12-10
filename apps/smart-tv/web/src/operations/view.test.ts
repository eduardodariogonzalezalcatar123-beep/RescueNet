// Lo que muestra el centro de operaciones (RF-50 a 53, E1 §5).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { boardRows, formatChrono, isOnline, Labels, mapPoints, unitsSummary, visibleRows } from './view.ts';
import { fromSnapshot } from '../sync/operations-state.ts';
import { catalogsFixture, snapshotFixture } from '../test-support/fixtures.ts';
import { OFFLINE_AFTER_SECONDS } from '../../../../../shared/contracts/personnel.ts';

const at = (timestamp: string) => Date.parse(timestamp);
const labels = () => new Labels(catalogsFixture());

describe('centro de operaciones: datos de la pantalla', () => {
  it('etiquetas y colores del catálogo; sin catálogo, el código', () => {
    assert.equal(labels().type('FIRE'), 'Incendio');
    assert.equal(labels().priority('CRITICAL'), 'Crítica');
    assert.equal(labels().priorityColor('CRITICAL'), '#C62828');
    assert.equal(labels().stage('EN_ROUTE'), 'En camino');
    const none = new Labels(null);
    assert.equal(none.type('FIRE'), 'FIRE');
    assert.equal(none.priorityColor('HIGH'), '#9E9E9E');
  });

  it('tablero: etapa, indicativo y cronómetros con la hora del servidor (RF-51, RF-53)', () => {
    const state = fromSnapshot(snapshotFixture()); // INC-000001: registrado 12:00:06, aceptado 12:00:16
    const [row] = boardRows(state, labels(), at('2026-12-09T12:05:16.000Z'));
    assert.equal(row!.folio, 'INC-000001');
    assert.equal(row!.type, 'Incendio');
    assert.equal(row!.priority, 'Crítica');
    assert.equal(row!.stage, 'Aceptado');
    assert.equal(row!.callSign, 'B-01');
    assert.equal(row!.secondsInStage, 300);
    assert.equal(row!.secondsTotal, 310);
    assert.equal(row!.needsReassignment, false);
  });

  it('un rechazo se ve como "necesita reasignación" (E7 §4)', () => {
    const snapshot = snapshotFixture();
    snapshot.incidents[0] = { ...snapshot.incidents[0]!, stage: 'REJECTED' };
    const [row] = boardRows(fromSnapshot(snapshot), labels(), Date.now());
    assert.equal(row!.stage, 'Rechazado: necesita reasignación');
    assert.equal(row!.needsReassignment, true);
  });

  it('las filas que no caben se cuentan aparte', () => {
    assert.deepEqual(visibleRows([1, 2, 3], 5), { rows: [1, 2, 3], hidden: 0 });
    assert.deepEqual(visibleRows([1, 2, 3, 4, 5, 6, 7], 5), { rows: [1, 2, 3, 4, 5], hidden: 2 });
  });

  it('"sin conexión" a partir de 150 s, igual que el servidor (E1 §5)', () => {
    const b01 = fromSnapshot(snapshotFixture()).brigadists.get('00000000-0000-4000-8000-000000000004')!;
    const received = at(b01.lastLocation!.receivedAt);
    assert.equal(OFFLINE_AFTER_SECONDS, 150);
    assert.equal(isOnline(b01, received + 149_999), true);
    assert.equal(isOnline(b01, received + 150_000), false);
    assert.equal(isOnline({ ...b01, lastLocation: null }, received), false);
  });

  it('unidades: totales por disponibilidad y disponibles por indicativo (RF-52)', () => {
    const snapshot = snapshotFixture(); // B-01 en misión, ubicación 12:00:04; B-02 disponible sin ubicación
    const off = { ...snapshot.brigadists[1]!, id: '00000000-0000-4000-8000-0000000000ff', callSign: 'B-03', availability: 'OFF_DUTY' as const };
    const summary = unitsSummary(fromSnapshot({ ...snapshot, brigadists: [...snapshot.brigadists, off] }), at('2026-12-09T12:00:10.000Z'));
    assert.deepEqual(summary.counts, { AVAILABLE: 1, ON_MISSION: 1, OFF_DUTY: 1 });
    assert.deepEqual(summary.available.map((b) => [b.callSign, b.online]), [['B-02', false]]);
    assert.equal(summary.offlineInService, 1, 'B-02 sin ubicación; fuera de servicio no cuenta');
  });

  it('mapa: incidentes con su color; brigadistas en servicio con ubicación (RF-50)', () => {
    const snapshot = snapshotFixture();
    const offDuty = { ...snapshot.brigadists[0]!, id: '00000000-0000-4000-8000-0000000000ff', callSign: 'B-09', availability: 'OFF_DUTY' as const };
    const points = mapPoints(fromSnapshot({ ...snapshot, brigadists: [...snapshot.brigadists, offDuty] }), labels(), at('2026-12-09T12:00:10.000Z'));
    assert.deepEqual(points.incidents.map((p) => [p.label, p.color]), [['INC-000001', '#C62828']]);
    assert.deepEqual(points.brigadists.map((p) => [p.label, p.availability, p.online]), [['B-01', 'ON_MISSION', true]]);
  });

  it('cronómetros legibles de lejos', () => {
    assert.equal(formatChrono(0), '00:00');
    assert.equal(formatChrono(256), '04:16');
    assert.equal(formatChrono(3725), '1:02:05');
    assert.equal(formatChrono(-3), '00:00');
  });
});
