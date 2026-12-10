// Qué evento sale hacia qué sala por cada hecho (E7 §2 y §3), con cargas validadas.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeEvents } from '../../../../shared/contracts/realtime.ts';
import type { DomainFact } from '../../platform/bus.ts';
import { routeFact } from './fact-router.ts';
import type { Emission } from './fact-router.ts';
import { BRIGADIST_ID, brigadist, incident, mission, supportRequest } from '../../../tests/helpers/realtime-samples.ts';

const SERVER_TIME = '2026-12-09T18:42:08.000Z';
const target = { brigadistId: BRIGADIST_ID, mission };
const B = `brigadist:${BRIGADIST_ID}`;

function route(fact: DomainFact): Emission[] {
  const emissions = routeFact(fact, SERVER_TIME);
  for (const { event, payload, room } of emissions) {
    // Cada carga cumple su contrato y lleva serverTime (ADR-011).
    RealtimeEvents[event].parse(payload);
    assert.equal((payload as { serverTime: string }).serverTime, SERVER_TIME);
    // La TV nunca recibe nombres de brigadistas (R-05).
    if (room === 'displays') assert.ok(!JSON.stringify(payload).includes('displayName'), `${event} a displays`);
  }
  return emissions;
}

const summary = (emissions: Emission[]) => emissions.map((e) => `${e.room} ${e.event}`);

describe('enrutamiento de hechos a eventos', () => {
  it('IncidentRegistered → incident.registered a admins y displays', () => {
    const out = route({ type: 'IncidentRegistered', incident });
    assert.deepEqual(summary(out), ['admins incident.registered', 'displays incident.registered']);
    assert.equal((out[0]!.payload as { incident: typeof incident }).incident.assignedBrigadist?.displayName, 'Brigadista Ficticio');
  });

  it('IncidentUpdated → incident.changed UPDATED con prioridad anterior; mission.changed al reloj asignado', () => {
    const out = route({ type: 'IncidentUpdated', incident, previousPriorityCode: 'HIGH', mission: target });
    assert.deepEqual(summary(out), ['admins incident.changed', 'displays incident.changed', `${B} mission.changed`]);
    assert.deepEqual(out.map((e) => (e.payload as { change?: string }).change), ['UPDATED', 'UPDATED', 'UPDATED']);
    assert.equal((out[0]!.payload as { previousPriorityCode: string }).previousPriorityCode, 'HIGH');
  });

  it('IncidentUpdated sin asignación: nada al reloj', () => {
    const out = route({ type: 'IncidentUpdated', incident, previousPriorityCode: null, mission: null });
    assert.deepEqual(summary(out), ['admins incident.changed', 'displays incident.changed']);
  });

  it('IncidentStageChanged → incident.changed con su causa; mission.changed solo con misión vigente', () => {
    for (const change of ['ACCEPTED', 'STAGE_CHANGED'] as const) {
      const out = route({ type: 'IncidentStageChanged', change, incident, mission: target });
      assert.deepEqual(summary(out), ['admins incident.changed', 'displays incident.changed', `${B} mission.changed`]);
      assert.ok(out.every((e) => (e.payload as { change: string }).change === change));
    }
    for (const change of ['REJECTED', 'CLOSED', 'CANCELLED'] as const) {
      const out = route({ type: 'IncidentStageChanged', change, incident, mission: null });
      assert.deepEqual(summary(out), ['admins incident.changed', 'displays incident.changed']);
    }
  });

  it('AssignmentCreated → incident.changed ASSIGNED y mission.assigned solo al reloj asignado', () => {
    const out = route({ type: 'AssignmentCreated', incident, mission: target });
    assert.deepEqual(summary(out), ['admins incident.changed', 'displays incident.changed', `${B} mission.assigned`]);
  });

  it('AssignmentEnded → mission.ended solo al reloj, con su motivo', () => {
    for (const reason of ['REJECTED', 'CLOSED', 'CANCELLED'] as const) {
      const out = route({
        type: 'AssignmentEnded',
        assignmentId: mission.assignmentId,
        incidentId: incident.id,
        folio: incident.folio,
        reason,
        incidentVersion: 7,
        brigadist: { ...brigadist, availability: 'AVAILABLE' },
      });
      assert.deepEqual(summary(out), [`${B} mission.ended`]);
      assert.equal((out[0]!.payload as { reason: string }).reason, reason);
    }
  });

  it('AvailabilityChanged → brigadist.changed a admins (con nombre) y displays (sin nombre), no al reloj', () => {
    const out = route({ type: 'AvailabilityChanged', brigadist });
    assert.deepEqual(summary(out), ['admins brigadist.changed', 'displays brigadist.changed']);
    assert.equal((out[0]!.payload as { brigadist: { displayName?: string } }).brigadist.displayName, 'Brigadista Ficticio');
  });

  it('LocationUpdated → brigadist.location a admins y displays', () => {
    const out = route({ type: 'LocationUpdated', brigadistId: BRIGADIST_ID, lastLocation: brigadist.lastLocation! });
    assert.deepEqual(summary(out), ['admins brigadist.location', 'displays brigadist.location']);
  });

  it('SupportRequested/Resolved → support.* a admins, displays y el solicitante; contador y misión (H7)', () => {
    for (const [type, event] of [['SupportRequested', 'support.requested'], ['SupportResolved', 'support.resolved']] as const) {
      const out = route({ type, supportRequest, incident, mission: target });
      assert.deepEqual(summary(out), [
        `admins ${event}`,
        `displays ${event}`,
        `${B} ${event}`,
        'admins incident.changed',
        'displays incident.changed',
        `${B} mission.changed`,
      ]);
      assert.equal((out[3]!.payload as { change: string }).change, 'SUPPORT_CHANGED');
    }
  });

  it('SessionRevoked no produce eventos', () => {
    assert.deepEqual(route({ type: 'SessionRevoked', sessionId: '00000000-0000-4000-8000-000000000001' }), []);
  });

  it('no modifica los objetos del hecho al quitar nombres', () => {
    route({ type: 'IncidentRegistered', incident });
    route({ type: 'AvailabilityChanged', brigadist });
    assert.equal(incident.assignedBrigadist?.displayName, 'Brigadista Ficticio');
    assert.equal(brigadist.displayName, 'Brigadista Ficticio');
  });
});
