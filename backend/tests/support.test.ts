// Solicitudes de apoyo (CU-15, CU-09, CU-19) y directorio (CU-20) contra PostgreSQL real.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import type { DomainFact } from '../src/platform/bus.ts';
import { createServices } from '../src/services.ts';
import { IncidentDetail, IncidentEventList } from '../../shared/contracts/incidents.ts';
import { Problem } from '../../shared/contracts/problem.ts';
import { Directory } from '../../shared/contracts/reference.ts';
import { SupportRequest, SupportRequestList } from '../../shared/contracts/support.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { JsonResponse, TestApp } from './helpers/http-app.ts';
import { addAdmin, addBrigadist, addDisplaySession, incidentBody } from './helpers/fixtures.ts';

describe('apoyo y directorio (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let app: TestApp;
  let admin: string;
  let display: string;
  let facts: DomainFact[];
  let nextCallSign = 1;

  before(async () => {
    pool = await createEmptyTestDatabase('support');
    await runMigrations(pool);
    admin = (await addAdmin(pool)).token;
    display = await addDisplaySession(pool);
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

  const newBrigadist = () => addBrigadist(pool, `S-${String(nextCallSign++).padStart(2, '0')}`);
  const stage = (id: string, token: string, target: string) => app.request('POST', `/incidents/${id}/stage`, { token, body: { target } });
  const ask = (incidentId: string, token: string, supportType: unknown) =>
    app.request('POST', `/incidents/${incidentId}/support-requests`, { token, body: { supportType } });
  const resolve = (id: string, token: string, body?: unknown) => app.request('POST', `/support-requests/${id}/resolve`, { token, body });
  const detail = async (id: string) => IncidentDetail.parse((await app.request('GET', `/incidents/${id}`, { token: admin })).body);
  const events = async (id: string) =>
    IncidentEventList.parse((await app.request('GET', `/incidents/${id}/events`, { token: admin })).body).items;

  function assertProblem(response: JsonResponse, status: number, code: string): Problem {
    assert.equal(response.status, status, JSON.stringify(response.body));
    const problem = Problem.parse(response.body);
    assert.equal(problem.code, code);
    return problem;
  }

  /** Incidente asignado al brigadista y llevado hasta `until` por el reloj. */
  async function mission(until: 'ASSIGNED' | 'ACCEPTED' | 'ON_SITE' = 'ACCEPTED') {
    const body = incidentBody();
    assert.equal((await app.request('POST', '/incidents', { token: admin, body })).status, 201);
    const b = await newBrigadist();
    const assigned = await app.request('POST', `/incidents/${body.id}/assignment`, { token: admin, body: { brigadistId: b.id } });
    assert.equal(assigned.status, 200);
    const path = { ASSIGNED: [], ACCEPTED: ['ACCEPTED'], ON_SITE: ['ACCEPTED', 'EN_ROUTE', 'ON_SITE'] }[until];
    for (const target of path) assert.equal((await stage(body.id, b.token, target)).status, 200);
    facts = [];
    return { incidentId: body.id, b };
  }

  describe('pedir apoyo (CU-15)', () => {
    it('crea la solicitud con la última ubicación, sube la versión y queda en la bitácora', async () => {
      const { incidentId, b } = await mission('ON_SITE');
      const location = { latitude: 19.4326, longitude: -99.1332, source: 'GPS', recordedAt: new Date().toISOString() };
      assert.equal((await app.request('POST', '/me/location', { token: b.token, body: location })).status, 204);
      facts = [];
      const before = (await detail(incidentId)).version;

      const created = await ask(incidentId, b.token, 'MEDICAL');
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const request = SupportRequest.parse(created.body);
      assert.equal(request.status, 'PENDING');
      assert.equal(request.supportType, 'MEDICAL');
      assert.deepEqual(request.location, { latitude: 19.4326, longitude: -99.1332 });
      assert.equal(request.brigadist.callSign, b.callSign);

      const after = await detail(incidentId);
      assert.equal(after.version, before + 1, 'pendingSupportCount cambió: la versión sube (ADR-010)');
      assert.equal(after.pendingSupportCount, 1);
      const last = (await events(incidentId)).at(-1)!;
      assert.equal(last.eventType, 'SUPPORT_REQUESTED');
      assert.equal(last.incidentVersion, after.version);
      assert.equal(last.actor.deviceType, 'WATCH');
      assert.deepEqual(last.details, { supportType: 'MEDICAL' });

      assert.deepEqual(
        facts.map((f) => f.type),
        ['SupportRequested'],
      );
      const fact = facts[0] as Extract<DomainFact, { supportRequest: unknown }>;
      assert.equal(fact.incident.version, after.version);
      assert.equal(fact.incident.pendingSupportCount, 1);
      assert.equal(fact.mission?.brigadistId, b.id);
      assert.equal(fact.mission?.mission.supportRequests?.length, 1);
    });

    it('un toque repetido del mismo tipo responde 200 con la pendiente; otro tipo crea otra (P-05)', async () => {
      const { incidentId, b } = await mission();
      const first = SupportRequest.parse((await ask(incidentId, b.token, 'FIRE')).body);
      facts = [];
      const version = (await detail(incidentId)).version;

      const again = await ask(incidentId, b.token, 'FIRE');
      assert.equal(again.status, 200);
      assert.equal(SupportRequest.parse(again.body).id, first.id);
      assert.equal((await detail(incidentId)).version, version, 'sin cambios');
      assert.deepEqual(facts, []);

      assert.equal((await ask(incidentId, b.token, 'SECURITY')).status, 201);
      assert.equal((await detail(incidentId)).pendingSupportCount, 2);
    });

    it('sin ubicación previa del reloj: se guarda sin ubicación', async () => {
      const { incidentId, b } = await mission();
      const request = SupportRequest.parse((await ask(incidentId, b.token, 'STAFF')).body);
      assert.equal(request.location, null);
    });

    it('rechaza fuera de etapa, de otro brigadista, de otro rol, con tipo inválido o incidente inexistente', async () => {
      const assigned = await mission('ASSIGNED');
      const early = assertProblem(await ask(assigned.incidentId, assigned.b.token, 'MEDICAL'), 409, 'INVALID_TRANSITION');
      assert.ok(early.current, 'trae el incidente vigente');

      const { incidentId } = await mission();
      const other = await newBrigadist();
      assertProblem(await ask(incidentId, other.token, 'MEDICAL'), 409, 'NOT_ASSIGNED_TO_YOU');
      assertProblem(await ask(incidentId, admin, 'MEDICAL'), 403, 'FORBIDDEN');
      assertProblem(await ask(incidentId, display, 'MEDICAL'), 403, 'FORBIDDEN');
      assertProblem(await ask(incidentId, assigned.b.token, 'POLICE'), 400, 'VALIDATION_FAILED');
      assertProblem(await ask(randomUUID(), assigned.b.token, 'MEDICAL'), 404, 'NOT_FOUND');
      assertProblem(await ask('no-es-uuid', assigned.b.token, 'MEDICAL'), 404, 'NOT_FOUND');
      assert.deepEqual(facts, []);
    });

    it('tras el cierre ya no se puede pedir apoyo', async () => {
      const { incidentId, b } = await mission('ON_SITE');
      assert.equal((await stage(incidentId, b.token, 'CONTROLLED')).status, 200);
      assert.equal((await stage(incidentId, admin, 'CLOSED')).status, 200);
      assertProblem(await ask(incidentId, b.token, 'MEDICAL'), 409, 'NOT_ASSIGNED_TO_YOU');
    });
  });

  describe('ver y atender (CU-19, CU-09)', () => {
    it('la lista es para ADMIN (con nombres) y DISPLAY (sin nombres); el reloj no la ve', async () => {
      const { incidentId, b } = await mission();
      const created = SupportRequest.parse((await ask(incidentId, b.token, 'OTHER')).body);

      const forAdmin = SupportRequestList.parse((await app.request('GET', '/support-requests', { token: admin })).body);
      const mine = forAdmin.items.find((s) => s.id === created.id);
      assert.equal(mine?.brigadist.displayName, `Brigadista ${b.callSign}`);
      assert.ok(forAdmin.items.every((s) => s.status === 'PENDING'), 'por omisión, solo pendientes');

      const tvRaw = await app.request('GET', '/support-requests', { token: display });
      const forTv = SupportRequestList.parse(tvRaw.body);
      assert.ok(forTv.items.some((s) => s.id === created.id));
      assert.ok(!JSON.stringify(tvRaw.body).includes('displayName'), 'la TV no recibe nombres (R-05)');

      assertProblem(await app.request('GET', '/support-requests', { token: b.token }), 403, 'FORBIDDEN');
      assertProblem(await app.request('GET', '/support-requests?status=OPEN', { token: admin }), 400, 'VALIDATION_FAILED');
    });

    it('atender con nota: RESOLVED, bitácora, versión y hecho; repetirlo no cambia nada', async () => {
      const { incidentId, b } = await mission();
      const created = SupportRequest.parse((await ask(incidentId, b.token, 'MEDICAL')).body);
      facts = [];
      const version = (await detail(incidentId)).version;

      const done = await resolve(created.id, admin, { note: '  Simulación: se coordinó por radio  ' });
      assert.equal(done.status, 200, JSON.stringify(done.body));
      const resolved = SupportRequest.parse(done.body);
      assert.equal(resolved.status, 'RESOLVED');
      assert.equal(resolved.resolutionNote, 'Simulación: se coordinó por radio');
      assert.ok(resolved.resolvedAt);

      const after = await detail(incidentId);
      assert.equal(after.version, version + 1);
      assert.equal(after.pendingSupportCount, 0);
      const last = (await events(incidentId)).at(-1)!;
      assert.equal(last.eventType, 'SUPPORT_RESOLVED');
      assert.equal(last.actor.deviceType, 'PHONE');
      assert.deepEqual(last.details, { note: 'Simulación: se coordinó por radio' });
      assert.deepEqual(
        facts.map((f) => f.type),
        ['SupportResolved'],
      );

      facts = [];
      const again = await resolve(created.id, admin, { note: 'otra' });
      assert.equal(again.status, 200);
      assert.equal(SupportRequest.parse(again.body).resolutionNote, 'Simulación: se coordinó por radio');
      assert.equal((await detail(incidentId)).version, version + 1);
      assert.deepEqual(facts, []);

      const list = SupportRequestList.parse((await app.request('GET', '/support-requests?status=RESOLVED', { token: admin })).body);
      assert.ok(list.items.some((s) => s.id === created.id));
      // Atendida: ya se puede pedir otra del mismo tipo.
      assert.equal((await ask(incidentId, b.token, 'MEDICAL')).status, 201);
    });

    it('atender sin cuerpo; rechaza otro rol, nota larga e id inexistente', async () => {
      const { incidentId, b } = await mission();
      const created = SupportRequest.parse((await ask(incidentId, b.token, 'FIRE')).body);
      assertProblem(await resolve(created.id, b.token), 403, 'FORBIDDEN');
      assertProblem(await resolve(created.id, display), 403, 'FORBIDDEN');
      assertProblem(await resolve(created.id, admin, { note: 'x'.repeat(501) }), 400, 'VALIDATION_FAILED');
      assertProblem(await resolve(randomUUID(), admin), 404, 'NOT_FOUND');

      const done = await resolve(created.id, admin);
      assert.equal(done.status, 200, JSON.stringify(done.body));
      assert.equal(SupportRequest.parse(done.body).resolutionNote, null);
      assert.deepEqual((await events(incidentId)).at(-1)!.details, {});
    });
  });

  describe('directorio (CU-20)', () => {
    it('ADMIN y DISPLAY lo leen con sus fuentes; el reloj no', async () => {
      for (const token of [admin, display]) {
        const response = await app.request('GET', '/reference/directory', { token });
        assert.equal(response.status, 200);
        const directory = Directory.parse(response.body);
        assert.ok(directory.items.some((e) => e.number === '911'));
        assert.ok(directory.sources.length > 0 && directory.sources.every((s) => s.url.startsWith('https://www.gob.mx/')));
      }
      const watch = await newBrigadist();
      assertProblem(await app.request('GET', '/reference/directory', { token: watch.token }), 403, 'FORBIDDEN');
      assertProblem(await app.request('GET', '/reference/directory'), 401, 'UNAUTHENTICATED');
    });
  });
});
