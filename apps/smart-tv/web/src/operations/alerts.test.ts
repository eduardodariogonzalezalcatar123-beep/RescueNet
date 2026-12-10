// Destacados de la TV (RF-56, E7 §4, H7-D).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { alertBorders, alertStrip, criticalOf, CRITICAL_HIGHLIGHT_MS, LiveAlerts } from './alerts.ts';
import { Labels } from './view.ts';
import { applyEvent, fromSnapshot } from '../sync/operations-state.ts';
import { catalogsFixture, eventFixture, snapshotFixture } from '../test-support/fixtures.ts';

const INCIDENT = '00000000-0000-4000-8000-000000000005';
const OTHER = '00000000-0000-4000-8000-000000000099';
const labels = () => new Labels(catalogsFixture());

/** Incidente crítico nuevo (OTHER) registrado a la hora `serverTime`. */
const registeredCritical = (serverTime: string, priorityCode = 'CRITICAL') =>
  eventFixture('incident.registered', 'rt.incident-registered', (raw) => {
    raw.serverTime = serverTime;
    raw.incident.id = OTHER;
    raw.incident.folio = 'INC-000099';
    raw.incident.priorityCode = priorityCode;
  });

const upgraded = (previousPriorityCode: string | null, version = 6) =>
  eventFixture('incident.changed', 'rt.incident-changed.updated', (raw) => {
    raw.change = 'UPDATED';
    raw.previousPriorityCode = previousPriorityCode;
    raw.incident.priorityCode = 'CRITICAL';
    raw.incident.version = version;
  });

describe('alertas de la TV', () => {
  it('reglas de E7 §4: crítico nuevo y subida a crítico; nada más', () => {
    assert.equal(criticalOf(registeredCritical('2026-12-09T12:01:00.000Z'))?.key, `critical-new:${OTHER}`);
    assert.equal(criticalOf(registeredCritical('2026-12-09T12:01:00.000Z', 'HIGH')), null);
    assert.equal(criticalOf(upgraded('HIGH'))?.key, `critical-up:${INCIDENT}:6`);
    assert.equal(criticalOf(upgraded('CRITICAL')), null, 'ya era crítico');
    assert.equal(criticalOf(upgraded(null)), null, 'no cambió la prioridad');
    assert.equal(criticalOf(eventFixture('incident.changed', 'rt.incident-changed.assigned')), null);
  });

  it('el aviso de crítico dura 60 s y no se repite', () => {
    const alerts = new LiveAlerts();
    const event = registeredCritical('2026-12-09T12:01:00.000Z');
    const at = Date.parse('2026-12-09T12:01:00.000Z');
    alerts.onEvent(event);
    alerts.onEvent(event); // el mismo evento otra vez (p. ej. guardado durante una foto)
    assert.equal(alerts.recent(at + 1_000).length, 1);
    assert.equal(alerts.recent(at + CRITICAL_HIGHLIGHT_MS - 1).length, 1);
    assert.equal(alerts.recent(at + CRITICAL_HIGHLIGHT_MS).length, 0);
    alerts.onEvent(event);
    assert.equal(alerts.recent(at + 1_000).length, 1, 'ya visto: no vuelve');
  });

  it('franja: apoyo, rechazo y crítico, con el borde de la fila', () => {
    let state = fromSnapshot(snapshotFixture());
    state = applyEvent(state, eventFixture('support.requested', 'rt.support-requested'));
    const event = registeredCritical('2026-12-09T12:01:00.000Z');
    state = applyEvent(state, event);
    const rejected = snapshotFixture();
    state = applyEvent(state, {
      name: 'incident.changed',
      payload: {
        serverTime: '2026-12-09T12:02:00.000Z',
        change: 'REJECTED',
        incident: { ...rejected.incidents[0]!, stage: 'REJECTED', version: 50, stageChangedAt: '2026-12-09T12:02:00.000Z' },
      },
    });
    const alerts = new LiveAlerts();
    alerts.onEvent(event);
    const strip = alertStrip(state, alerts.recent(Date.parse('2026-12-09T12:01:30.000Z')), labels());
    assert.deepEqual(
      strip.map((a) => [a.kind, a.tag, a.text]),
      [
        ['support', 'Apoyo', 'INC-000001: B-01 pide médico'],
        ['rejected', 'Rechazo', 'INC-000001: reasignar'],
        ['critical', 'Crítico', 'INC-000099: incidente nuevo'],
      ],
    );
    const borders = alertBorders(strip);
    assert.equal(borders.get(INCIDENT), strip[0]!.color, 'la alerta más importante manda');
    assert.equal(borders.get(OTHER), '#C62828');
  });

  it('un incidente cerrado o que ya no es crítico deja de destacarse', () => {
    let state = fromSnapshot(snapshotFixture());
    state = applyEvent(state, eventFixture('support.requested', 'rt.support-requested'));
    const closed = snapshotFixture().incidents[0]!;
    state = applyEvent(state, {
      name: 'incident.changed',
      payload: { serverTime: '2026-12-09T12:03:00.000Z', change: 'CLOSED', incident: { ...closed, stage: 'CLOSED', version: 60 } },
    });
    assert.equal(state.pendingSupport.size, 1, 'el apoyo sigue pendiente en el servidor');
    assert.deepEqual(alertStrip(state, [], labels()), [], 'pero no se destaca: el incidente ya no está activo');

    let other = applyEvent(fromSnapshot(snapshotFixture()), registeredCritical('2026-12-09T12:01:00.000Z'));
    const alerts = new LiveAlerts();
    alerts.onEvent(registeredCritical('2026-12-09T12:01:00.000Z'));
    const downgraded = { ...other.incidents.get(OTHER)!, priorityCode: 'HIGH' as const, version: 2 };
    other = applyEvent(other, { name: 'incident.changed', payload: { serverTime: '2026-12-09T12:01:10.000Z', change: 'UPDATED', incident: downgraded } });
    assert.deepEqual(alertStrip(other, alerts.recent(Date.parse('2026-12-09T12:01:20.000Z')), labels()), []);
  });
});
