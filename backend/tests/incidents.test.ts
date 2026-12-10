// Módulo incidents contra PostgreSQL real y HTTP real (CU-02, 03, 04, 06; P-02; docs/06 §2.3 y §4).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import { AuthService } from '../src/modules/auth/index.ts';
import { DomainBus } from '../src/platform/bus.ts';
import { createServices } from '../src/services.ts';
import { hashPassword } from '../src/modules/auth/password.ts';
import { SessionGrant } from '../../shared/contracts/auth.ts';
import { IncidentDetail, IncidentEvent, IncidentEventList, IncidentPage } from '../../shared/contracts/incidents.ts';
import { Problem } from '../../shared/contracts/problem.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { JsonResponse, TestApp } from './helpers/http-app.ts';

const PASSWORD = 'contrasena-de-prueba';

function newIncident(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    typeCode: 'FIRE',
    priorityCode: 'HIGH',
    description: 'Humo en bodega (simulación)',
    location: { latitude: 19.4326, longitude: -99.1332, reference: 'Puerta norte' },
    ...overrides,
  };
}

describe('incidents (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let app: TestApp;
  let admin: string;
  let brigadistId: string;
  let otherBrigadistId: string;

  /** Sesiones de reloj y TV creadas directamente: el emparejamiento ya se prueba en auth. */
  async function sessionFor(role: 'BRIGADIST' | 'DISPLAY', userId: string | null): Promise<string> {
    const auth = new AuthService(pool, new DomainBus());
    const token = randomUUID() + randomUUID();
    const { createHash } = await import('node:crypto');
    await pool.query(`INSERT INTO sessions (token_hash, user_id, role, device_type) VALUES ($1, $2, $3, $4)`, [
      createHash('sha256').update(token).digest('hex'),
      userId,
      role,
      role === 'BRIGADIST' ? 'WATCH' : 'TV',
    ]);
    assert.ok(await auth.authenticate(token));
    return token;
  }

  async function addBrigadist(username: string, callSign: string, name: string): Promise<string> {
    const { rows } = await pool.query(
      `INSERT INTO users (username, display_name, role) VALUES ($1, $2, 'BRIGADIST') RETURNING id`,
      [username, name],
    );
    await pool.query(`INSERT INTO brigadists (user_id, call_sign, availability) VALUES ($1, $2, 'AVAILABLE')`, [rows[0].id, callSign]);
    return rows[0].id;
  }

  before(async () => {
    pool = await createEmptyTestDatabase('incidents');
    await runMigrations(pool);
    await pool.query(
      `INSERT INTO users (username, display_name, role, password_hash) VALUES ('admin', 'Coordinación', 'ADMIN', $1)`,
      [await hashPassword(PASSWORD)],
    );
    brigadistId = await addBrigadist('b01', 'B-01', 'Brigadista Alfa');
    otherBrigadistId = await addBrigadist('b02', 'B-02', 'Brigadista Bravo');
    app = await startApp(createServices(pool));
    const login = await app.request('POST', '/auth/login', { body: { username: 'admin', password: PASSWORD } });
    admin = SessionGrant.parse(login.body).token;
  });
  after(async () => {
    await app?.close();
    await pool?.end();
  });

  function assertProblem(response: JsonResponse, status: number, code: string) {
    assert.equal(response.status, status, JSON.stringify(response.body));
    assert.equal(Problem.parse(response.body).code, code);
  }

  async function register(body = newIncident()): Promise<IncidentDetail> {
    const response = await app.request('POST', '/incidents', { token: admin, body });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return IncidentDetail.parse(response.body);
  }

  describe('alta (CU-02)', () => {
    it('registra con folio, etapa REGISTERED, versión 1 y la entrada INCIDENT_REGISTERED', async () => {
      const incident = await register();
      assert.match(incident.folio, /^INC-\d{6}$/);
      assert.equal(incident.stage, 'REGISTERED');
      assert.equal(incident.version, 1);
      assert.equal(incident.createdBy.displayName, 'Coordinación');
      assert.equal(incident.assignment, null);
      assert.equal(incident.timings.stageEnteredAt.REGISTERED, incident.createdAt);
      assert.equal(incident.timings.totalSeconds, null);

      const events = IncidentEventList.parse((await app.request('GET', `/incidents/${incident.id}/events`, { token: admin })).body);
      assert.deepEqual(events.items.map((e) => e.eventType), ['INCIDENT_REGISTERED']);
      assert.deepEqual(events.items[0]!.actor, { role: 'ADMIN', userId: incident.createdBy.id, displayName: 'Coordinación', deviceType: 'PHONE' });
    });

    it('reenviar el mismo id y contenido devuelve 200 con el existente, sin duplicar', async () => {
      const body = newIncident();
      const first = await register(body);
      const retry = await app.request('POST', '/incidents', { token: admin, body });
      assert.equal(retry.status, 200);
      assert.equal(IncidentDetail.parse(retry.body).folio, first.folio);
      const { rows } = await pool.query('SELECT count(*)::int AS n FROM incident_events WHERE incident_id = $1', [body.id]);
      assert.equal(rows[0].n, 1);
      // El reintento no consume números de folio: el siguiente alta lleva el consecutivo.
      const next = await register();
      assert.equal(Number(next.folio.slice(4)), Number(first.folio.slice(4)) + 1);
    });

    it('el reintento sigue valiendo aunque el incidente se haya editado después', async () => {
      const body = newIncident();
      await register(body);
      await app.request('PATCH', `/incidents/${body.id}`, { token: admin, body: { priorityCode: 'CRITICAL', description: 'Otra' } });
      assert.equal((await app.request('POST', '/incidents', { token: admin, body })).status, 200);
    });

    it('mismo id con otro contenido: 409 IDEMPOTENCY_MISMATCH', async () => {
      const body = newIncident();
      await register(body);
      assertProblem(await app.request('POST', '/incidents', { token: admin, body: { ...body, priorityCode: 'LOW' } }), 409, 'IDEMPOTENCY_MISMATCH');
    });

    it('dos envíos simultáneos del mismo id crean un solo incidente', async () => {
      const body = newIncident();
      const results = await Promise.all([1, 2, 3].map(() => app.request('POST', '/incidents', { token: admin, body })));
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 201]);
    });

    it('valida: tipo inexistente, coordenadas fuera de rango, descripción vacía, campos extra', async () => {
      const cases = [
        [newIncident({ typeCode: 'ALIEN' }), 'typeCode'],
        [newIncident({ location: { latitude: 91, longitude: 0 } }), 'location.latitude'],
        [newIncident({ description: '   ' }), 'description'],
        [{ ...newIncident(), extra: true }, ''],
      ] as const;
      for (const [body, path] of cases) {
        const response = await app.request('POST', '/incidents', { token: admin, body });
        assertProblem(response, 400, 'VALIDATION_FAILED');
        if (path) assert.ok(Problem.parse(response.body).errors?.some((e) => e.path === path), JSON.stringify(response.body));
      }
    });

    it('solo un administrador registra: TV y reloj reciben 403', async () => {
      for (const token of [await sessionFor('DISPLAY', null), await sessionFor('BRIGADIST', brigadistId)]) {
        assertProblem(await app.request('POST', '/incidents', { token, body: newIncident() }), 403, 'FORBIDDEN');
      }
    });
  });

  describe('lista (CU-03)', () => {
    let ids: string[];
    before(async () => {
      // Base limpia para conocer exactamente el orden.
      await pool.query(`ALTER TABLE incident_events DISABLE TRIGGER USER; DELETE FROM incident_events;
                        ALTER TABLE incident_events ENABLE TRIGGER USER; DELETE FROM incidents;`);
      ids = [];
      for (const priorityCode of ['LOW', 'CRITICAL', 'MEDIUM', 'CRITICAL', 'HIGH']) {
        ids.push((await register(newIncident({ priorityCode }))).id);
      }
      await pool.query(`UPDATE incidents SET stage = 'CLOSED' WHERE id = $1`, [ids[2]]);
      await pool.query(`UPDATE incidents SET stage = 'CANCELLED' WHERE id = $1`, [ids[0]]);
    });

    it('activos por defecto, ordenados por prioridad (desc) y antigüedad (asc)', async () => {
      const page = IncidentPage.parse((await app.request('GET', '/incidents', { token: admin })).body);
      assert.deepEqual(page.items.map((i) => i.id), [ids[1], ids[3], ids[4]]);
      assert.equal(page.nextCursor, null);
    });

    it('filtra por alcance, etapa y prioridad', async () => {
      const get = async (query: string) =>
        IncidentPage.parse((await app.request('GET', `/incidents?${query}`, { token: admin })).body).items.map((i) => i.id);
      assert.deepEqual(await get('scope=closed'), [ids[2]]);
      assert.deepEqual(await get('scope=cancelled'), [ids[0]]);
      assert.equal((await get('scope=all')).length, 5);
      assert.deepEqual(await get('priority=CRITICAL'), [ids[1], ids[3]]);
      assert.deepEqual(await get('scope=all&stage=CLOSED'), [ids[2]]);
    });

    it('pagina con cursor sin repetir ni saltar elementos', async () => {
      const seen: string[] = [];
      let cursor: string | null | undefined;
      do {
        const query = `scope=all&limit=2${cursor ? `&cursor=${cursor}` : ''}`;
        const page = IncidentPage.parse((await app.request('GET', `/incidents?${query}`, { token: admin })).body);
        assert.ok(page.items.length <= 2);
        seen.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor;
      } while (cursor);
      assert.deepEqual(seen, [ids[1], ids[3], ids[4], ids[2], ids[0]]);
    });

    it('parámetros inválidos: 400', async () => {
      for (const query of ['limit=0', 'limit=101', 'scope=todo', 'cursor=basura', 'desconocido=1']) {
        assertProblem(await app.request('GET', `/incidents?${query}`, { token: admin }), 400, 'VALIDATION_FAILED');
      }
    });

    it('la TV lista; el reloj no (403)', async () => {
      assert.equal((await app.request('GET', '/incidents', { token: await sessionFor('DISPLAY', null) })).status, 200);
      assertProblem(await app.request('GET', '/incidents', { token: await sessionFor('BRIGADIST', brigadistId) }), 403, 'FORBIDDEN');
    });
  });

  describe('detalle (CU-04) y privacidad de la TV (R-05)', () => {
    let incident: IncidentDetail;
    before(async () => {
      incident = await register();
      // La asignación y el apoyo los crea dispatch en H2.4; aquí se insertan directamente.
      const admins = await pool.query(`SELECT id FROM users WHERE username = 'admin'`);
      const assignment = await pool.query(
        `INSERT INTO assignments (incident_id, brigadist_id, assigned_by) VALUES ($1, $2, $3) RETURNING id`,
        [incident.id, brigadistId, admins.rows[0].id],
      );
      await pool.query(
        `INSERT INTO support_requests (incident_id, assignment_id, brigadist_id, support_type) VALUES ($1, $2, $3, 'MEDICAL')`,
        [incident.id, assignment.rows[0].id, brigadistId],
      );
      await pool.query(`UPDATE brigadists SET last_latitude = 19.43, last_longitude = -99.13, last_location_source = 'SIMULATED',
                          last_location_at = now(), last_location_recorded_at = now() WHERE user_id = $1`, [brigadistId]);
    });

    it('el administrador ve nombres, asignación con brigadista completo y apoyos', async () => {
      const detail = IncidentDetail.parse((await app.request('GET', `/incidents/${incident.id}`, { token: admin })).body);
      assert.equal(detail.assignedBrigadist?.displayName, 'Brigadista Alfa');
      assert.equal(detail.assignment?.status, 'ACTIVE');
      assert.equal(detail.assignment?.brigadist.callSign, 'B-01');
      assert.equal(detail.assignment?.brigadist.online, true);
      assert.equal(detail.assignment?.brigadist.activeIncidentId, incident.id);
      assert.equal(detail.pendingSupportCount, 1);
      assert.equal(detail.supportRequests[0]?.brigadist.displayName, 'Brigadista Alfa');
    });

    it('la TV recibe los mismos datos sin displayName de brigadistas, en detalle y lista', async () => {
      const tv = await sessionFor('DISPLAY', null);
      const response = await app.request('GET', `/incidents/${incident.id}`, { token: tv });
      const detail = IncidentDetail.parse(response.body);
      assert.equal(detail.assignment?.brigadist.callSign, 'B-01');
      const page = (await app.request('GET', '/incidents', { token: tv })).body;
      for (const body of [response.body, page]) {
        assert.ok(!JSON.stringify(body).includes('Brigadista Alfa'), 'la TV no debe recibir el nombre del brigadista');
      }
    });

    it('un brigadista ve solo los incidentes en los que tiene o tuvo asignación', async () => {
      const own = await app.request('GET', `/incidents/${incident.id}`, { token: await sessionFor('BRIGADIST', brigadistId) });
      assert.equal(own.status, 200);
      const other = await app.request('GET', `/incidents/${incident.id}`, { token: await sessionFor('BRIGADIST', otherBrigadistId) });
      assertProblem(other, 403, 'FORBIDDEN');
    });

    it('incidente inexistente o id mal formado: 404; la bitácora es solo del administrador', async () => {
      assertProblem(await app.request('GET', `/incidents/${randomUUID()}`, { token: admin }), 404, 'NOT_FOUND');
      assertProblem(await app.request('GET', '/incidents/no-es-uuid', { token: admin }), 404, 'NOT_FOUND');
      assertProblem(await app.request('GET', `/incidents/${incident.id}/events`, { token: await sessionFor('DISPLAY', null) }), 403, 'FORBIDDEN');
    });
  });

  describe('edición (CU-06)', () => {
    it('cambia descripción y prioridad: versión +1 y UNA entrada con ambos cambios (RT-01)', async () => {
      const incident = await register();
      const response = await app.request('PATCH', `/incidents/${incident.id}`, {
        token: admin,
        body: { description: 'Humo denso', priorityCode: 'CRITICAL', expectedVersion: 1 },
      });
      const updated = IncidentDetail.parse(response.body);
      assert.equal(updated.version, 2);
      assert.equal(updated.priorityCode, 'CRITICAL');

      const events = IncidentEventList.parse((await app.request('GET', `/incidents/${incident.id}/events`, { token: admin })).body).items;
      const edits = events.filter((e) => e.eventType === 'INCIDENT_UPDATED');
      assert.equal(edits.length, 1);
      assert.equal(edits[0]!.incidentVersion, 2);
      assert.deepEqual(edits[0]!.details, {
        changes: [
          { field: 'description', old: 'Humo en bodega (simulación)', new: 'Humo denso' },
          { field: 'priorityCode', old: 'HIGH', new: 'CRITICAL' },
        ],
      });
    });

    it('los mismos valores no cambian la versión ni escriben en la bitácora', async () => {
      const incident = await register();
      const response = await app.request('PATCH', `/incidents/${incident.id}`, { token: admin, body: { priorityCode: 'HIGH' } });
      assert.equal(IncidentDetail.parse(response.body).version, 1);
      const events = IncidentEventList.parse((await app.request('GET', `/incidents/${incident.id}/events`, { token: admin })).body);
      assert.equal(events.items.length, 1);
    });

    it('expectedVersion desfasada: 409 VERSION_MISMATCH con el estado vigente en current', async () => {
      const incident = await register();
      await app.request('PATCH', `/incidents/${incident.id}`, { token: admin, body: { description: 'v2' } });
      const response = await app.request('PATCH', `/incidents/${incident.id}`, { token: admin, body: { description: 'v3', expectedVersion: 1 } });
      assertProblem(response, 409, 'VERSION_MISMATCH');
      assert.equal(IncidentDetail.parse(Problem.parse(response.body).current).description, 'v2');
    });

    it('un incidente cerrado no se edita: 409 INVALID_TRANSITION', async () => {
      const incident = await register();
      await pool.query(`UPDATE incidents SET stage = 'CLOSED' WHERE id = $1`, [incident.id]);
      assertProblem(await app.request('PATCH', `/incidents/${incident.id}`, { token: admin, body: { description: 'x' } }), 409, 'INVALID_TRANSITION');
    });

    it('cuerpo vacío o solo expectedVersion: 400', async () => {
      const incident = await register();
      for (const body of [{}, { expectedVersion: 1 }]) {
        assertProblem(await app.request('PATCH', `/incidents/${incident.id}`, { token: admin, body }), 400, 'VALIDATION_FAILED');
      }
    });

    it('dos ediciones simultáneas con la misma expectedVersion: una gana y la otra recibe 409', async () => {
      const incident = await register();
      const results = await Promise.all(
        ['A', 'B'].map((text) => app.request('PATCH', `/incidents/${incident.id}`, { token: admin, body: { description: text, expectedVersion: 1 } })),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    });
  });

  describe('notas (P-02)', () => {
    it('agrega una nota, también en un incidente cerrado; reenviarla no la duplica', async () => {
      const incident = await register();
      await pool.query(`UPDATE incidents SET stage = 'CLOSED' WHERE id = $1`, [incident.id]);
      const note = { id: randomUUID(), text: 'Se desvió por obra en la calle' };
      const first = await app.request('POST', `/incidents/${incident.id}/notes`, { token: admin, body: note });
      assert.equal(first.status, 201);
      const event = IncidentEvent.parse(first.body);
      assert.equal(event.eventType, 'NOTE_ADDED');
      assert.equal(event.incidentVersion, 1);

      const retry = await app.request('POST', `/incidents/${incident.id}/notes`, { token: admin, body: note });
      assert.equal(retry.status, 200);
      assert.equal(IncidentEvent.parse(retry.body).id, event.id);

      const changed = await app.request('POST', `/incidents/${incident.id}/notes`, { token: admin, body: { ...note, text: 'otro' } });
      assertProblem(changed, 409, 'IDEMPOTENCY_MISMATCH');
    });
  });
});
