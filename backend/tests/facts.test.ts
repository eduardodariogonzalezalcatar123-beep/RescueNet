// Hechos que publica cada comando (E3 §2.5, H3-A, RT-04), contra PostgreSQL real.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import type { DomainFact } from '../src/platform/bus.ts';
import { createServices } from '../src/services.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { TestApp } from './helpers/http-app.ts';
import { addAdmin, addBrigadist, incidentBody } from './helpers/fixtures.ts';

describe('hechos publicados por los comandos (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let app: TestApp;
  let admin: string;
  let facts: DomainFact[];
  let nextCallSign = 1;

  before(async () => {
    pool = await createEmptyTestDatabase('facts');
    await runMigrations(pool);
    admin = (await addAdmin(pool)).token;
    const services = createServices(pool);
    services.bus.subscribe((fact) => facts.push(fact));
    app = await startApp(services);
  });
  after(async () => {
    await app?.close();
    await pool?.end();
  });
  beforeEach(() => {
    facts = [];
  });

  const newBrigadist = () => addBrigadist(pool, `F-${String(nextCallSign++).padStart(2, '0')}`);
  const types = () => facts.map((f) => (f.type === 'IncidentStageChanged' ? `${f.type}:${f.change}` : f.type));

  async function newIncident(): Promise<string> {
    const body = incidentBody();
    assert.equal((await app.request('POST', '/incidents', { token: admin, body })).status, 201);
    return body.id;
  }
  const stage = (id: string, token: string, body: object) => app.request('POST', `/incidents/${id}/stage`, { token, body });

  it('alta: IncidentRegistered con el resumen confirmado; el reintento no publica', async () => {
    const body = incidentBody();
    await app.request('POST', '/incidents', { token: admin, body });
    assert.deepEqual(types(), ['IncidentRegistered']);
    const fact = facts[0] as Extract<DomainFact, { type: 'IncidentRegistered' }>;
    assert.equal(fact.incident.id, body.id);
    assert.equal(fact.incident.version, 1);
    facts = [];
    assert.equal((await app.request('POST', '/incidents', { token: admin, body })).status, 200);
    assert.deepEqual(facts, []);
  });

  it('edición: IncidentUpdated con la prioridad anterior y la misión si hay asignación; sin cambios no publica', async () => {
    const id = await newIncident();
    const b = await newBrigadist();
    await app.request('POST', `/incidents/${id}/assignment`, { token: admin, body: { brigadistId: b.id } });
    facts = [];
    await app.request('PATCH', `/incidents/${id}`, { token: admin, body: { priorityCode: 'CRITICAL' } });
    const fact = facts[0] as Extract<DomainFact, { type: 'IncidentUpdated' }>;
    assert.deepEqual(types(), ['IncidentUpdated']);
    assert.equal(fact.previousPriorityCode, 'HIGH');
    assert.equal(fact.incident.priorityCode, 'CRITICAL');
    assert.equal(fact.mission?.brigadistId, b.id);
    assert.equal(fact.mission?.mission.priorityCode, 'CRITICAL');
    assert.equal(fact.mission?.mission.version, fact.incident.version);

    facts = [];
    await app.request('PATCH', `/incidents/${id}`, { token: admin, body: { description: 'Solo descripción' } });
    assert.equal((facts[0] as Extract<DomainFact, { type: 'IncidentUpdated' }>).previousPriorityCode, null);
    facts = [];
    await app.request('PATCH', `/incidents/${id}`, { token: admin, body: { description: 'Solo descripción' } });
    assert.deepEqual(facts, []);
  });

  it('ciclo completo: la secuencia de hechos de cada comando, con versiones del estado confirmado', async () => {
    const id = await newIncident();
    const b = await newBrigadist();
    facts = [];

    await app.request('POST', `/incidents/${id}/assignment`, { token: admin, body: { brigadistId: b.id } });
    assert.deepEqual(types(), ['AssignmentCreated', 'AvailabilityChanged']);
    const created = facts[0] as Extract<DomainFact, { type: 'AssignmentCreated' }>;
    assert.equal(created.incident.version, 2);
    assert.equal(created.mission.brigadistId, b.id);
    assert.equal(created.mission.mission.stage, 'ASSIGNED');
    assert.equal((facts[1] as Extract<DomainFact, { type: 'AvailabilityChanged' }>).brigadist.availability, 'ON_MISSION');

    for (const [target, change, version] of [
      ['ACCEPTED', 'ACCEPTED', 3],
      ['EN_ROUTE', 'STAGE_CHANGED', 4],
      ['ON_SITE', 'STAGE_CHANGED', 5],
      ['CONTROLLED', 'STAGE_CHANGED', 6],
    ] as const) {
      facts = [];
      await stage(id, b.token, { target });
      assert.deepEqual(types(), [`IncidentStageChanged:${change}`], target);
      const fact = facts[0] as Extract<DomainFact, { type: 'IncidentStageChanged' }>;
      assert.equal(fact.incident.version, version);
      assert.equal(fact.mission?.mission.stage, target, 'el reloj recibe la etapa nueva');
    }

    facts = [];
    await stage(id, admin, { target: 'CLOSED' });
    assert.deepEqual(types(), ['IncidentStageChanged:CLOSED', 'AssignmentEnded', 'AvailabilityChanged']);
    const [changed, ended, availability] = facts as [
      Extract<DomainFact, { type: 'IncidentStageChanged' }>,
      Extract<DomainFact, { type: 'AssignmentEnded' }>,
      Extract<DomainFact, { type: 'AvailabilityChanged' }>,
    ];
    assert.equal(changed.mission, null, 'sin asignación activa ya no hay mission.changed');
    assert.equal(ended.reason, 'CLOSED');
    assert.equal(ended.incidentVersion, 7);
    assert.equal(ended.brigadist.availability, 'AVAILABLE');
    assert.equal(availability.brigadist.availability, 'AVAILABLE');
  });

  it('rechazo y cancelación terminan la misión con su motivo; cancelar sin asignación no la menciona', async () => {
    const id = await newIncident();
    const b = await newBrigadist();
    await app.request('POST', `/incidents/${id}/assignment`, { token: admin, body: { brigadistId: b.id } });
    facts = [];
    await stage(id, b.token, { target: 'REJECTED', reason: 'BUSY' });
    assert.deepEqual(types(), ['IncidentStageChanged:REJECTED', 'AssignmentEnded', 'AvailabilityChanged']);
    assert.equal((facts[1] as Extract<DomainFact, { type: 'AssignmentEnded' }>).reason, 'REJECTED');

    facts = [];
    await stage(id, admin, { target: 'CANCELLED', reason: 'Prueba' });
    assert.deepEqual(types(), ['IncidentStageChanged:CANCELLED'], 'ya no tenía asignación activa');

    const other = await newIncident();
    await app.request('POST', `/incidents/${other}/assignment`, { token: admin, body: { brigadistId: b.id } });
    facts = [];
    await stage(other, admin, { target: 'CANCELLED', reason: 'Prueba' });
    assert.deepEqual(types(), ['IncidentStageChanged:CANCELLED', 'AssignmentEnded', 'AvailabilityChanged']);
    assert.equal((facts[1] as Extract<DomainFact, { type: 'AssignmentEnded' }>).reason, 'CANCELLED');
  });

  it('comandos rechazados o repetidos no publican nada (RT-04)', async () => {
    const id = await newIncident();
    const b = await newBrigadist();
    await app.request('POST', `/incidents/${id}/assignment`, { token: admin, body: { brigadistId: b.id } });
    await stage(id, b.token, { target: 'ACCEPTED' });
    facts = [];
    await stage(id, b.token, { target: 'ACCEPTED' }); // reintento: changed false
    await stage(id, b.token, { target: 'ON_SITE' }); // 409 INVALID_TRANSITION
    await stage(id, admin, { target: 'ACCEPTED' }); // 403
    await app.request('POST', `/incidents/${id}/assignment`, { token: admin, body: { brigadistId: (await newBrigadist()).id } }); // 409
    assert.deepEqual(facts, []);
  });

  it('disponibilidad y ubicación', async () => {
    const b = await newBrigadist();
    await app.request('PUT', '/me/availability', { token: b.token, body: { availability: 'OFF_DUTY' } });
    await app.request('PUT', '/me/availability', { token: b.token, body: { availability: 'OFF_DUTY' } }); // sin cambio
    assert.deepEqual(types(), ['AvailabilityChanged']);

    facts = [];
    await app.request('PUT', '/me/availability', { token: b.token, body: { availability: 'AVAILABLE' } });
    const point = { latitude: 19.43, longitude: -99.13, source: 'SIMULATED', recordedAt: '2026-12-09T12:00:10Z' };
    await app.request('POST', '/me/location', { token: b.token, body: point });
    await app.request('POST', '/me/location', { token: b.token, body: { ...point, recordedAt: '2026-12-09T12:00:05Z' } }); // más antiguo
    assert.deepEqual(types(), ['AvailabilityChanged', 'LocationUpdated']);
    const location = facts[1] as Extract<DomainFact, { type: 'LocationUpdated' }>;
    assert.equal(location.brigadistId, b.id);
    assert.equal(location.lastLocation.latitude, 19.43);
    assert.ok(Math.abs(Date.parse(location.lastLocation.receivedAt) - Date.now()) < 5000, 'hora del servidor');
  });
});
