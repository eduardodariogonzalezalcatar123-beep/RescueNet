// Ciclo operativo contra PostgreSQL real (CU-05, 07, 08, 11, 12, 13; ADR-010; RSK-09).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import { createServices } from '../src/services.ts';
import { CommandResult } from '../../shared/contracts/dispatch.ts';
import { IncidentDetail, IncidentEventList } from '../../shared/contracts/incidents.ts';
import { Brigadist } from '../../shared/contracts/personnel.ts';
import { Problem } from '../../shared/contracts/problem.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { JsonResponse, TestApp } from './helpers/http-app.ts';
import { addAdmin, addBrigadist, addDisplaySession, incidentBody } from './helpers/fixtures.ts';

type BrigadistFixture = Awaited<ReturnType<typeof addBrigadist>>;

describe('dispatch (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let app: TestApp;
  let admin: string;
  let secondAdmin: string;
  let nextCallSign = 1;

  before(async () => {
    pool = await createEmptyTestDatabase('dispatch');
    await runMigrations(pool);
    admin = (await addAdmin(pool)).token;
    secondAdmin = (await addAdmin(pool, 'admin2')).token;
    app = await startApp(createServices(pool));
  });
  after(async () => {
    await app?.close();
    await pool?.end();
  });

  const newBrigadist = (availability: 'AVAILABLE' | 'OFF_DUTY' = 'AVAILABLE') =>
    addBrigadist(pool, `B-${String(nextCallSign++).padStart(2, '0')}`, availability);

  async function newIncident(): Promise<string> {
    const body = incidentBody();
    const response = await app.request('POST', '/incidents', { token: admin, body });
    assert.equal(response.status, 201);
    return body.id;
  }

  const assign = (incidentId: string, brigadistId: string, token = admin) =>
    app.request('POST', `/incidents/${incidentId}/assignment`, { token, body: { brigadistId } });
  const stage = (incidentId: string, token: string, body: Record<string, unknown>) =>
    app.request('POST', `/incidents/${incidentId}/stage`, { token, body });

  function ok(response: JsonResponse, changed = true): CommandResult {
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const result = CommandResult.parse(response.body);
    assert.equal(result.changed, changed);
    return result;
  }

  function assertProblem(response: JsonResponse, status: number, code: string): Problem {
    assert.equal(response.status, status, JSON.stringify(response.body));
    const problem = Problem.parse(response.body);
    assert.equal(problem.code, code);
    return problem;
  }

  async function availabilityOf(brigadistId: string): Promise<string> {
    const { rows } = await pool.query('SELECT availability FROM brigadists WHERE user_id = $1', [brigadistId]);
    return rows[0].availability;
  }

  async function eventsOf(incidentId: string) {
    return IncidentEventList.parse((await app.request('GET', `/incidents/${incidentId}/events`, { token: admin })).body).items;
  }

  describe('recorrido completo', () => {
    it('asignar → aceptar → en camino → en sitio → controlado → cerrar', async () => {
      const incidentId = await newIncident();
      const b = await newBrigadist();

      let result = ok(await assign(incidentId, b.id));
      assert.equal(result.incident.stage, 'ASSIGNED');
      assert.equal(result.incident.version, 2);
      assert.equal(result.incident.assignedBrigadist?.callSign, b.callSign);
      assert.equal(result.incident.assignment?.brigadist.availability, 'ON_MISSION');

      for (const target of ['ACCEPTED', 'EN_ROUTE', 'ON_SITE', 'CONTROLLED']) {
        result = ok(await stage(incidentId, b.token, { target }));
        assert.equal(result.incident.stage, target);
      }
      assert.ok(result.incident.assignment?.acceptedAt);
      assert.equal(await availabilityOf(b.id), 'ON_MISSION', 'sigue en misión hasta el cierre (E1 §8.1)');

      result = ok(await stage(incidentId, admin, { target: 'CLOSED', note: 'Sin lesionados' }));
      const detail = result.incident;
      assert.equal(detail.stage, 'CLOSED');
      assert.equal(detail.version, 7);
      assert.equal(detail.assignment?.status, 'COMPLETED');
      assert.equal(detail.assignedBrigadist, null);
      assert.equal(await availabilityOf(b.id), 'AVAILABLE');
      for (const key of ['assignmentSeconds', 'responseSeconds', 'travelSeconds', 'onSiteSeconds', 'totalSeconds'] as const) {
        assert.equal(typeof detail.timings[key], 'number', key);
      }

      const events = await eventsOf(incidentId);
      assert.deepEqual(
        events.map((e) => [e.eventType, e.fromStage ?? null, e.toStage ?? null, e.incidentVersion, e.actor.deviceType]),
        [
          ['INCIDENT_REGISTERED', null, null, 1, 'PHONE'],
          ['ASSIGNED', 'REGISTERED', 'ASSIGNED', 2, 'PHONE'],
          ['ACCEPTED', 'ASSIGNED', 'ACCEPTED', 3, 'WATCH'],
          ['STAGE_CHANGED', 'ACCEPTED', 'EN_ROUTE', 4, 'WATCH'],
          ['STAGE_CHANGED', 'EN_ROUTE', 'ON_SITE', 5, 'WATCH'],
          ['STAGE_CHANGED', 'ON_SITE', 'CONTROLLED', 6, 'WATCH'],
          ['CLOSED', 'CONTROLLED', 'CLOSED', 7, 'PHONE'],
        ],
      );
      assert.deepEqual(events.at(-1)!.details, { note: 'Sin lesionados' });
      assert.deepEqual(events[1]!.details, { brigadistId: b.id, callSign: b.callSign });
    });
  });

  describe('idempotencia (destino explícito, ADR-010)', () => {
    it('repetir asignar, aceptar o cerrar responde changed: false sin tocar versión ni bitácora', async () => {
      const incidentId = await newIncident();
      const b = await newBrigadist();
      ok(await assign(incidentId, b.id));
      assert.equal(ok(await assign(incidentId, b.id), false).incident.version, 2);
      ok(await stage(incidentId, b.token, { target: 'ACCEPTED' }));
      assert.equal(ok(await stage(incidentId, b.token, { target: 'ACCEPTED' }), false).incident.version, 3);
      for (const target of ['EN_ROUTE', 'ON_SITE', 'CONTROLLED']) ok(await stage(incidentId, b.token, { target }));
      ok(await stage(incidentId, admin, { target: 'CLOSED' }));
      ok(await stage(incidentId, admin, { target: 'CLOSED' }), false);
      assert.equal((await eventsOf(incidentId)).length, 7);
    });

    it('repetir un rechazo responde changed: false', async () => {
      const incidentId = await newIncident();
      const b = await newBrigadist();
      ok(await assign(incidentId, b.id));
      ok(await stage(incidentId, b.token, { target: 'REJECTED', reason: 'TOO_FAR' }));
      ok(await stage(incidentId, b.token, { target: 'REJECTED', reason: 'TOO_FAR' }), false);
    });
  });

  describe('rechazo y reasignación (CU-12)', () => {
    it('rechazar libera al brigadista, guarda el motivo y permite reasignar a otro', async () => {
      const incidentId = await newIncident();
      const first = await newBrigadist();
      const second = await newBrigadist();
      ok(await assign(incidentId, first.id));
      const rejected = ok(await stage(incidentId, first.token, { target: 'REJECTED', reason: 'BUSY' })).incident;
      assert.equal(rejected.stage, 'REJECTED');
      assert.equal(rejected.assignment?.status, 'REJECTED');
      assert.equal(rejected.assignment?.rejectionReason, 'BUSY');
      assert.equal(await availabilityOf(first.id), 'AVAILABLE');

      const reassigned = ok(await assign(incidentId, second.id)).incident;
      assert.equal(reassigned.stage, 'ASSIGNED');
      assert.equal(reassigned.assignment?.brigadist.callSign, second.callSign);
      // El primero ya no puede actuar sobre la misión.
      assertProblem(await stage(incidentId, first.token, { target: 'ACCEPTED' }), 409, 'NOT_ASSIGNED_TO_YOU');
      assert.deepEqual((await eventsOf(incidentId)).find((e) => e.eventType === 'REJECTED')?.details, { reason: 'BUSY' });
    });
  });

  describe('cancelación (CU-07)', () => {
    it('desde cualquier etapa activa, incluida Controlado; libera al brigadista', async () => {
      for (const reach of [[], ['ACCEPTED'], ['ACCEPTED', 'EN_ROUTE', 'ON_SITE', 'CONTROLLED']]) {
        const incidentId = await newIncident();
        const b = await newBrigadist();
        ok(await assign(incidentId, b.id));
        for (const target of reach) ok(await stage(incidentId, b.token, { target }));
        const cancelled = ok(await stage(incidentId, admin, { target: 'CANCELLED', reason: 'Falsa alarma' })).incident;
        assert.equal(cancelled.stage, 'CANCELLED');
        assert.equal(cancelled.assignment?.status, 'CANCELLED');
        assert.equal(await availabilityOf(b.id), 'AVAILABLE');
        // El reloj recibe NOT_ASSIGNED_TO_YOU y vuelve a su foto inicial.
        assertProblem(await stage(incidentId, b.token, { target: 'EN_ROUTE' }), 409, 'NOT_ASSIGNED_TO_YOU');
      }
    });

    it('sin asignación (Registrado): cancela y no toca brigadistas', async () => {
      const incidentId = await newIncident();
      const cancelled = ok(await stage(incidentId, admin, { target: 'CANCELLED', reason: 'Duplicado' })).incident;
      assert.equal(cancelled.stage, 'CANCELLED');
      assert.equal(cancelled.assignment, null);
    });
  });

  describe('permisos y transiciones inválidas', () => {
    it('cada destino solo lo pide su rol: 403', async () => {
      const incidentId = await newIncident();
      const b = await newBrigadist();
      ok(await assign(incidentId, b.id));
      assertProblem(await stage(incidentId, admin, { target: 'ACCEPTED' }), 403, 'FORBIDDEN');
      assertProblem(await stage(incidentId, b.token, { target: 'CANCELLED', reason: 'x' }), 403, 'FORBIDDEN');
      assertProblem(await stage(incidentId, await addDisplaySession(pool), { target: 'ACCEPTED' }), 403, 'FORBIDDEN');
      assertProblem(await assign(incidentId, b.id, b.token), 403, 'FORBIDDEN');
    });

    it('otro brigadista: NOT_ASSIGNED_TO_YOU, sin datos del incidente', async () => {
      const incidentId = await newIncident();
      ok(await assign(incidentId, (await newBrigadist()).id));
      const problem = assertProblem(await stage(incidentId, (await newBrigadist()).token, { target: 'ACCEPTED' }), 409, 'NOT_ASSIGNED_TO_YOU');
      assert.equal(problem.current, undefined);
    });

    it('saltarse etapas o cerrar antes de Controlado: 409 INVALID_TRANSITION con el estado vigente', async () => {
      const incidentId = await newIncident();
      const b = await newBrigadist();
      ok(await assign(incidentId, b.id));
      ok(await stage(incidentId, b.token, { target: 'ACCEPTED' }));
      const skip = assertProblem(await stage(incidentId, b.token, { target: 'ON_SITE' }), 409, 'INVALID_TRANSITION');
      assert.equal(IncidentDetail.parse(skip.current).stage, 'ACCEPTED');
      assertProblem(await stage(incidentId, admin, { target: 'CLOSED' }), 409, 'INVALID_TRANSITION');
      // Un incidente cerrado o cancelado no admite nada más.
      ok(await stage(incidentId, admin, { target: 'CANCELLED', reason: 'Fin de la prueba' }));
      assertProblem(await stage(incidentId, admin, { target: 'CLOSED' }), 409, 'INVALID_TRANSITION');
    });

    it('asignar: incidente ya asignado a otro, brigadista fuera de servicio o inexistente', async () => {
      const incidentId = await newIncident();
      ok(await assign(incidentId, (await newBrigadist()).id));
      const notAssignable = assertProblem(await assign(incidentId, (await newBrigadist()).id), 409, 'INCIDENT_NOT_ASSIGNABLE');
      assert.equal(IncidentDetail.parse(notAssignable.current).stage, 'ASSIGNED');

      const offDuty = await newBrigadist('OFF_DUTY');
      const unavailable = assertProblem(await assign(await newIncident(), offDuty.id), 409, 'BRIGADIST_UNAVAILABLE');
      assert.equal(Brigadist.parse(unavailable.current).availability, 'OFF_DUTY');

      assertProblem(await assign(await newIncident(), randomUUID()), 404, 'NOT_FOUND');
      assertProblem(await assign(randomUUID(), offDuty.id), 404, 'NOT_FOUND');
    });

    it('validación del cuerpo: rechazo sin motivo del catálogo, cancelar sin motivo, destino desconocido', async () => {
      const incidentId = await newIncident();
      for (const body of [{ target: 'REJECTED' }, { target: 'REJECTED', reason: 'CANSADO' }, { target: 'CANCELLED' },
        { target: 'CANCELLED', reason: '  ' }, { target: 'ASSIGNED' }, { target: 'ACCEPTED', extra: 1 }]) {
        assertProblem(await stage(incidentId, admin, body), 400, 'VALIDATION_FAILED');
      }
    });
  });

  describe('concurrencia (RSK-09, ADR-010)', () => {
    async function consistent(brigadist: BrigadistFixture) {
      const { rows } = await pool.query(
        `SELECT b.availability, count(a.id)::int AS active
           FROM brigadists b LEFT JOIN assignments a ON a.brigadist_id = b.user_id AND a.status = 'ACTIVE'
          WHERE b.user_id = $1 GROUP BY b.availability`,
        [brigadist.id],
      );
      // En misión ⇔ exactamente una asignación activa.
      assert.equal(rows[0].availability === 'ON_MISSION', rows[0].active === 1, JSON.stringify(rows[0]));
      assert.ok(rows[0].active <= 1);
    }

    it('dos administradores asignan el mismo brigadista a dos incidentes a la vez (20 rondas)', async () => {
      for (let round = 0; round < 20; round++) {
        const b = await newBrigadist();
        const [first, second] = [await newIncident(), await newIncident()];
        const results = await Promise.all([assign(first, b.id, admin), assign(second, b.id, secondAdmin)]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], `ronda ${round}`);
        assert.equal(Problem.parse(results.find((r) => r.status === 409)!.body).code, 'BRIGADIST_UNAVAILABLE');
        await consistent(b);
      }
    });

    it('dos administradores asignan brigadistas distintos al mismo incidente a la vez (20 rondas)', async () => {
      for (let round = 0; round < 20; round++) {
        const incidentId = await newIncident();
        const [b1, b2] = [await newBrigadist(), await newBrigadist()];
        const results = await Promise.all([assign(incidentId, b1.id, admin), assign(incidentId, b2.id, secondAdmin)]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409], `ronda ${round}`);
        assert.equal(Problem.parse(results.find((r) => r.status === 409)!.body).code, 'INCIDENT_NOT_ASSIGNABLE');
        // El perdedor sigue disponible.
        assert.deepEqual([await availabilityOf(b1.id), await availabilityOf(b2.id)].sort(), ['AVAILABLE', 'ON_MISSION']);
      }
    });

    it('el brigadista acepta mientras el administrador cancela: el estado final siempre es coherente (20 rondas)', async () => {
      for (let round = 0; round < 20; round++) {
        const incidentId = await newIncident();
        const b = await newBrigadist();
        ok(await assign(incidentId, b.id));
        const [accept, cancel] = await Promise.all([
          stage(incidentId, b.token, { target: 'ACCEPTED' }),
          stage(incidentId, admin, { target: 'CANCELLED', reason: 'Prueba de concurrencia' }),
        ]);
        ok(cancel);
        // O aceptó antes (200) o la cancelación ganó y el reloj recibe NOT_ASSIGNED_TO_YOU.
        if (accept.status !== 200) assertProblem(accept, 409, 'NOT_ASSIGNED_TO_YOU');
        const { rows } = await pool.query(`SELECT stage FROM incidents WHERE id = $1`, [incidentId]);
        assert.equal(rows[0].stage, 'CANCELLED');
        assert.equal(await availabilityOf(b.id), 'AVAILABLE');
        const versions = (await eventsOf(incidentId)).map((e) => e.incidentVersion);
        assert.deepEqual(versions, [...versions].sort((x, y) => x - y), 'versiones crecientes en la bitácora');
        await consistent(b);
      }
    });
  });
});
