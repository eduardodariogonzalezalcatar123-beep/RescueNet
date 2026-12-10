// Reglas de orden de E7 §5, con los mismos ejemplos que OperationsStateTest de core:sync.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEvent, EMPTY_OPERATIONS, fromSnapshot, sortedIncidents } from './operations-state.ts';
import { eventFixture, snapshotFixture } from '../test-support/fixtures.ts';
import type { SupportRequest } from '../../../../../shared/contracts/support.ts';

const INCIDENT = '00000000-0000-4000-8000-000000000005';
const B01 = '00000000-0000-4000-8000-000000000004';

const registered = () => eventFixture('incident.registered', 'rt.incident-registered');
const assigned = () => eventFixture('incident.changed', 'rt.incident-changed.assigned');
const updated = () => eventFixture('incident.changed', 'rt.incident-changed.updated');

describe('OperationsState (E7 §5)', () => {
  it('la foto inicial trae incidentes activos, brigadistas y apoyos', () => {
    const state = fromSnapshot(snapshotFixture());
    assert.equal(state.incidents.size, 1);
    assert.deepEqual([...state.brigadists.values()].map((b) => b.callSign).sort(), ['B-01', 'B-02']);
    assert.equal(state.pendingSupport.size, 0);
  });

  it('aplica los cambios en orden de versión y descarta los repetidos o viejos', () => {
    let state = applyEvent(EMPTY_OPERATIONS, registered());
    state = applyEvent(state, assigned());
    state = applyEvent(state, updated());
    assert.equal(state.incidents.get(INCIDENT)?.version, 3);
    assert.equal(state.incidents.get(INCIDENT)?.priorityCode, 'CRITICAL');

    // La versión 2 llega repetida tras reconectar: no cambia nada (mismo objeto).
    assert.equal(applyEvent(state, assigned()), state);
    // Desordenados: la 3 antes que la 2.
    const outOfOrder = applyEvent(applyEvent(applyEvent(EMPTY_OPERATIONS, registered()), updated()), assigned());
    assert.equal(outOfOrder.incidents.get(INCIDENT)?.version, 3);
  });

  it('un incidente cerrado sale y un evento viejo no lo hace reaparecer, ni tras una foto nueva', () => {
    let state = applyEvent(applyEvent(EMPTY_OPERATIONS, registered()), assigned());
    const closed = eventFixture('incident.changed', 'rt.incident-changed.updated', (raw) => {
      raw.change = 'CLOSED';
      raw.incident.stage = 'CLOSED';
      raw.incident.version = 9;
    });
    state = applyEvent(state, closed);
    assert.equal(state.incidents.has(INCIDENT), false);
    assert.equal(applyEvent(state, updated()), state, 'la versión 3 llega tarde');

    // Foto nueva sin ese incidente (ya no está activo): la versión conocida se conserva.
    const snapshot = { ...snapshotFixture(), incidents: [] };
    const afterSnapshot = fromSnapshot(snapshot, state);
    assert.equal(applyEvent(afterSnapshot, updated()).incidents.has(INCIDENT), false);
  });

  it('brigadistas por versión; la ubicación, por hora de recepción del servidor', () => {
    const state = fromSnapshot(snapshotFixture()); // B-01 versión 3, ubicación de las 12:00:04
    assert.equal(applyEvent(state, eventFixture('brigadist.changed', 'rt.brigadist-changed')), state, 'versión 2 < 3');

    const older = eventFixture('brigadist.location', 'rt.brigadist-location', (raw) => {
      raw.lastLocation.receivedAt = '2026-12-09T12:00:01.000Z';
    });
    assert.equal(applyEvent(state, older), state);

    const newer = eventFixture('brigadist.location', 'rt.brigadist-location', (raw) => {
      raw.lastLocation.receivedAt = '2026-12-09T12:00:30.000Z';
      raw.lastLocation.latitude = 19.44;
    });
    const moved = applyEvent(state, newer);
    assert.equal(moved.brigadists.get(B01)?.lastLocation?.latitude, 19.44);

    // Un cambio de disponibilidad con una ubicación más vieja conserva la conocida.
    const availability = eventFixture('brigadist.changed', 'rt.brigadist-changed', (raw) => {
      raw.brigadist.version = 4;
      raw.brigadist.lastLocation = { ...raw.brigadist.lastLocation, latitude: 1, longitude: 1, source: 'GPS', receivedAt: '2026-12-09T12:00:02.000Z' };
    });
    const after = applyEvent(moved, availability);
    assert.equal(after.brigadists.get(B01)?.availability, 'AVAILABLE');
    assert.equal(after.brigadists.get(B01)?.lastLocation?.latitude, 19.44);
  });

  it('una solicitud de apoyo resuelta nunca vuelve a pendiente', () => {
    const request: SupportRequest = {
      id: '00000000-0000-4000-8000-0000000000aa',
      incidentId: INCIDENT,
      brigadist: { id: B01, callSign: 'B-01' },
      supportType: 'MEDICAL',
      status: 'PENDING',
      createdAt: '2026-12-09T12:00:20.000Z',
    };
    const support = (status: 'PENDING' | 'RESOLVED') =>
      ({ name: 'support.requested', payload: { serverTime: '2026-12-09T12:00:21.000Z', supportRequest: { ...request, status } } }) as const;
    let state = applyEvent(EMPTY_OPERATIONS, support('PENDING'));
    assert.equal(state.pendingSupport.size, 1);
    state = applyEvent(state, { ...support('RESOLVED'), name: 'support.resolved' });
    assert.equal(state.pendingSupport.size, 0);
    assert.equal(applyEvent(state, support('PENDING')), state);
  });

  it('el tablero ordena por prioridad, luego antigüedad, luego id (como el servidor)', () => {
    const base = snapshotFixture().incidents[0]!;
    const make = (id: string, priorityCode: 'LOW' | 'HIGH' | 'CRITICAL', createdAt: string) => ({ ...base, id, folio: id, priorityCode, createdAt });
    const snapshot = {
      ...snapshotFixture(),
      incidents: [
        make('c', 'HIGH', '2026-12-09T12:00:05.000Z'),
        make('a', 'LOW', '2026-12-09T11:00:00.000Z'),
        make('b', 'HIGH', '2026-12-09T12:00:01.000Z'),
        make('d', 'CRITICAL', '2026-12-09T12:30:00.000Z'),
        make('e', 'HIGH', '2026-12-09T12:00:01.000Z'),
      ],
    };
    assert.deepEqual(sortedIncidents(fromSnapshot(snapshot)).map((i) => i.id), ['d', 'b', 'e', 'c', 'a']);
  });
});
