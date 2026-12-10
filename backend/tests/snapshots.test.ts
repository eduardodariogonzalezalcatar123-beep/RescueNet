// Fotos iniciales (ADR-002, R-04): /snapshot/operations y /me/mission.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import { createServices } from '../src/services.ts';
import { WatchSnapshot } from '../../shared/contracts/dispatch.ts';
import { OperationsSnapshot } from '../../shared/contracts/incidents.ts';
import { Problem } from '../../shared/contracts/problem.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { TestApp } from './helpers/http-app.ts';
import { addAdmin, addBrigadist, addDisplaySession, incidentBody } from './helpers/fixtures.ts';

describe('fotos iniciales (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let app: TestApp;
  let admin: string;
  let b1: Awaited<ReturnType<typeof addBrigadist>>;
  let b2: Awaited<ReturnType<typeof addBrigadist>>;
  let active: string;
  let closed: string;

  before(async () => {
    pool = await createEmptyTestDatabase('snapshots');
    await runMigrations(pool);
    const adminUser = await addAdmin(pool);
    admin = adminUser.token;
    b1 = await addBrigadist(pool, 'S-01');
    b2 = await addBrigadist(pool, 'S-02', 'OFF_DUTY');
    app = await startApp(createServices(pool));

    // Un incidente activo asignado a S-01 con un apoyo pendiente y otro resuelto; otro cerrado.
    const a = incidentBody({ priorityCode: 'CRITICAL' });
    const c = incidentBody();
    active = a.id;
    closed = c.id;
    await app.request('POST', '/incidents', { token: admin, body: a });
    await app.request('POST', '/incidents', { token: admin, body: c });
    await app.request('POST', `/incidents/${active}/assignment`, { token: admin, body: { brigadistId: b1.id } });
    await app.request('POST', `/incidents/${active}/stage`, { token: b1.token, body: { target: 'ACCEPTED' } });
    await app.request('POST', `/incidents/${closed}/stage`, { token: admin, body: { target: 'CANCELLED', reason: 'Prueba' } });
    // Los apoyos los crea support en H7; aquí se insertan directamente.
    const { rows } = await pool.query(`SELECT id FROM assignments WHERE incident_id = $1`, [active]);
    await pool.query(
      `INSERT INTO support_requests (incident_id, assignment_id, brigadist_id, support_type) VALUES ($1, $2, $3, 'MEDICAL')`,
      [active, rows[0].id, b1.id],
    );
    await pool.query(
      `INSERT INTO support_requests (incident_id, assignment_id, brigadist_id, support_type, status, resolved_at, resolved_by)
       VALUES ($1, $2, $3, 'FIRE', 'RESOLVED', now(), $4)`,
      [active, rows[0].id, b1.id, adminUser.id],
    );
  });
  after(async () => {
    await app?.close();
    await pool?.end();
  });

  describe('GET /snapshot/operations', () => {
    it('trae activos, todos los brigadistas y solo los apoyos pendientes, en una petición', async () => {
      const snapshot = OperationsSnapshot.parse((await app.request('GET', '/snapshot/operations', { token: admin })).body);
      assert.deepEqual(snapshot.incidents.map((i) => i.id), [active]);
      assert.equal(snapshot.incidents[0]!.pendingSupportCount, 1);
      assert.deepEqual(snapshot.brigadists.map((b) => [b.callSign, b.availability]), [['S-01', 'ON_MISSION'], ['S-02', 'OFF_DUTY']]);
      assert.equal(snapshot.brigadists[0]!.activeIncidentId, active);
      assert.deepEqual(snapshot.pendingSupportRequests.map((s) => s.supportType), ['MEDICAL']);
      assert.ok(snapshot.pendingSupportRequests[0]!.incidentFolio);
      assert.ok(Math.abs(Date.parse(snapshot.serverTime) - Date.now()) < 5000);
    });

    it('la TV recibe lo mismo sin displayName de brigadistas; el reloj no puede pedirla', async () => {
      const response = await app.request('GET', '/snapshot/operations', { token: await addDisplaySession(pool) });
      const snapshot = OperationsSnapshot.parse(response.body);
      assert.equal(snapshot.brigadists.length, 2);
      assert.ok(!JSON.stringify(response.body).includes('displayName'));
      const forbidden = await app.request('GET', '/snapshot/operations', { token: b1.token });
      assert.equal(Problem.parse(forbidden.body).code, 'FORBIDDEN');
    });
  });

  describe('GET /me/mission', () => {
    it('con misión: datos del incidente, etapa, versión y apoyos', async () => {
      const snapshot = WatchSnapshot.parse((await app.request('GET', '/me/mission', { token: b1.token })).body);
      assert.equal(snapshot.brigadist.callSign, 'S-01');
      assert.equal(snapshot.brigadist.availability, 'ON_MISSION');
      assert.equal(snapshot.mission?.incidentId, active);
      assert.equal(snapshot.mission?.stage, 'ACCEPTED');
      assert.equal(snapshot.mission?.version, 3);
      assert.equal(snapshot.mission?.priorityCode, 'CRITICAL');
      assert.equal(snapshot.mission?.supportRequests?.length, 2);
    });

    it('sin misión: mission es null', async () => {
      const snapshot = WatchSnapshot.parse((await app.request('GET', '/me/mission', { token: b2.token })).body);
      assert.equal(snapshot.mission, null);
      assert.equal(snapshot.brigadist.availability, 'OFF_DUTY');
    });

    it('en Controlado sigue mostrando la misión (esperando cierre); al cerrar, null', async () => {
      for (const target of ['EN_ROUTE', 'ON_SITE', 'CONTROLLED']) {
        await app.request('POST', `/incidents/${active}/stage`, { token: b1.token, body: { target } });
      }
      let snapshot = WatchSnapshot.parse((await app.request('GET', '/me/mission', { token: b1.token })).body);
      assert.equal(snapshot.mission?.stage, 'CONTROLLED');
      await app.request('POST', `/incidents/${active}/stage`, { token: admin, body: { target: 'CLOSED' } });
      snapshot = WatchSnapshot.parse((await app.request('GET', '/me/mission', { token: b1.token })).body);
      assert.equal(snapshot.mission, null);
      assert.equal(snapshot.brigadist.availability, 'AVAILABLE');
    });

    it('solo el reloj: el administrador recibe 403', async () => {
      assert.equal((await app.request('GET', '/me/mission', { token: admin })).status, 403);
    });
  });
});
