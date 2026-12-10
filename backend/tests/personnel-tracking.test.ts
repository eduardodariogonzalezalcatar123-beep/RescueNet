// Disponibilidad, lista de brigadistas y ubicación (CU-14, CU-16, RF-14, D-06, P-06).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import { createServices } from '../src/services.ts';
import { Brigadist, BrigadistList } from '../../shared/contracts/personnel.ts';
import { TrackList } from '../../shared/contracts/tracking.ts';
import { Problem } from '../../shared/contracts/problem.ts';
import { distanceMeters } from '../src/modules/personnel/index.ts';
import { effectiveRecordedAt } from '../src/modules/tracking/service.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { JsonResponse, TestApp } from './helpers/http-app.ts';
import { addAdmin, addBrigadist, addDisplaySession, incidentBody } from './helpers/fixtures.ts';

const ZOCALO = { latitude: 19.4326, longitude: -99.1332 };

function point(latitude: number, longitude: number, recordedAt: string) {
  return { latitude, longitude, accuracyM: 8, source: 'SIMULATED', recordedAt };
}

describe('personnel y tracking (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let app: TestApp;
  let admin: string;

  before(async () => {
    pool = await createEmptyTestDatabase('personnel');
    await runMigrations(pool);
    admin = (await addAdmin(pool)).token;
    // Estas pruebas envían varios puntos seguidos; el límite de H5-E2 se prueba aparte.
    app = await startApp(createServices(pool, { tracking: { minReportIntervalMs: 0 } }));
  });
  after(async () => {
    await app?.close();
    await pool?.end();
  });

  function assertProblem(response: JsonResponse, status: number, code: string) {
    assert.equal(response.status, status, JSON.stringify(response.body));
    assert.equal(Problem.parse(response.body).code, code);
  }

  const report = (token: string, body: unknown) => app.request('POST', '/me/location', { token, body });

  describe('disponibilidad (CU-16)', () => {
    it('pasa entre AVAILABLE y OFF_DUTY; repetirla no cambia la versión', async () => {
      const b = await addBrigadist(pool, 'D-01');
      const off = Brigadist.parse((await app.request('PUT', '/me/availability', { token: b.token, body: { availability: 'OFF_DUTY' } })).body);
      assert.equal(off.availability, 'OFF_DUTY');
      assert.equal(off.version, 2);
      const again = Brigadist.parse((await app.request('PUT', '/me/availability', { token: b.token, body: { availability: 'OFF_DUTY' } })).body);
      assert.equal(again.version, 2);
      assert.equal(off.displayName, 'Brigadista D-01');
    });

    it('con misión activa: 409 ON_MISSION; ON_MISSION no se puede pedir', async () => {
      const b = await addBrigadist(pool, 'D-02');
      const body = incidentBody();
      await app.request('POST', '/incidents', { token: admin, body });
      await app.request('POST', `/incidents/${body.id}/assignment`, { token: admin, body: { brigadistId: b.id } });
      assertProblem(await app.request('PUT', '/me/availability', { token: b.token, body: { availability: 'OFF_DUTY' } }), 409, 'ON_MISSION');
      assertProblem(await app.request('PUT', '/me/availability', { token: b.token, body: { availability: 'ON_MISSION' } }), 400, 'VALIDATION_FAILED');
      assertProblem(await app.request('PUT', '/me/availability', { token: admin, body: { availability: 'OFF_DUTY' } }), 403, 'FORBIDDEN');
    });
  });

  describe('ubicación (CU-14)', () => {
    it('fuera de servicio: 409 NOT_IN_SERVICE', async () => {
      const b = await addBrigadist(pool, 'L-01', 'OFF_DUTY');
      assertProblem(await report(b.token, point(19.43, -99.13, '2026-12-09T12:00:00Z')), 409, 'NOT_IN_SERVICE');
    });

    it('disponible: guarda la última ubicación, sin recorrido; un punto más antiguo se ignora', async () => {
      const b = await addBrigadist(pool, 'L-02');
      assert.equal((await report(b.token, point(19.43, -99.13, '2026-12-09T12:00:10Z'))).status, 204);
      assert.equal((await report(b.token, point(10, 10, '2026-12-09T12:00:05Z'))).status, 204);
      const { rows } = await pool.query(
        `SELECT last_latitude, (SELECT count(*)::int FROM location_points WHERE brigadist_id = $1) AS points
           FROM brigadists WHERE user_id = $1`,
        [b.id],
      );
      assert.deepEqual(rows[0], { last_latitude: 19.43, points: 0 });
    });

    it('con misión: guarda el recorrido y el administrador lo consulta', async () => {
      const b = await addBrigadist(pool, 'L-03');
      const body = incidentBody();
      await app.request('POST', '/incidents', { token: admin, body });
      await app.request('POST', `/incidents/${body.id}/assignment`, { token: admin, body: { brigadistId: b.id } });
      await report(b.token, point(19.42, -99.14, '2026-12-09T12:01:00Z'));
      await report(b.token, point(19.425, -99.135, '2026-12-09T12:01:05Z'));
      const track = TrackList.parse((await app.request('GET', `/incidents/${body.id}/track`, { token: admin })).body);
      assert.deepEqual(track.items.map((p) => p.latitude), [19.42, 19.425]);
      assertProblem(await app.request('GET', `/incidents/${body.id}/track`, { token: b.token }), 403, 'FORBIDDEN');
    });

    it('valida el cuerpo y el rol', async () => {
      const b = await addBrigadist(pool, 'L-04');
      assertProblem(await report(b.token, { ...point(91, 0, '2026-12-09T12:00:00Z') }), 400, 'VALIDATION_FAILED');
      assertProblem(await report(admin, point(19, -99, '2026-12-09T12:00:00Z')), 403, 'FORBIDDEN');
    });
  });

  describe('límite de envíos y reloj adelantado (H5-E2, H5-E3)', () => {
    // App propia con el límite real y un reloj controlado por la prueba.
    let clock = Date.parse('2026-12-09T12:00:00Z');
    let limited: TestApp;
    before(async () => {
      limited = await startApp(createServices(pool, { tracking: { now: () => clock } }));
    });
    after(() => limited?.close());
    const send = (token: string, body: unknown) => limited.request('POST', '/me/location', { token, body });
    const at = (offsetMs: number) => new Date(clock + offsetMs).toISOString();

    it('como mucho un punto cada 5 s por sesión: el exceso recibe 429 con Retry-After', async () => {
      const b = await addBrigadist(pool, 'R-01');
      const other = await addBrigadist(pool, 'R-02');
      assert.equal((await send(b.token, point(19.43, -99.13, at(0)))).status, 204);
      const tooSoon = await send(b.token, point(19.44, -99.13, at(1000)));
      assertProblem(tooSoon, 429, 'RATE_LIMITED');
      assert.ok(Number(tooSoon.headers.get('retry-after')) > 0);
      assert.equal((await send(other.token, point(19.43, -99.13, at(0)))).status, 204, 'otra sesión no se ve afectada');
      clock += 5_000;
      assert.equal((await send(b.token, point(19.45, -99.13, at(0)))).status, 204);
    });

    it('un reloj adelantado no bloquea los puntos siguientes', async () => {
      const b = await addBrigadist(pool, 'R-03');
      clock += 10_000;
      // El dispositivo va 1 h adelantado: el punto se ordena con la hora de recepción.
      assert.equal((await send(b.token, point(19.41, -99.13, at(3_600_000)))).status, 204);
      clock += 5_000;
      // Ya con la hora corregida (ADR-011), el siguiente punto se acepta.
      assert.equal((await send(b.token, point(19.42, -99.13, at(0)))).status, 204);
      const { rows } = await pool.query('SELECT last_latitude, last_location_recorded_at FROM brigadists WHERE user_id = $1', [b.id]);
      assert.equal(rows[0].last_latitude, 19.42);
      assert.equal(rows[0].last_location_recorded_at.getTime(), clock);
    });

    it('hasta 5 s por delante se respeta la hora del dispositivo', () => {
      const now = Date.parse('2026-12-09T12:00:00Z');
      assert.equal(effectiveRecordedAt(new Date(now + 5_000), now).getTime(), now + 5_000);
      assert.equal(effectiveRecordedAt(new Date(now + 5_001), now).getTime(), now);
      assert.equal(effectiveRecordedAt(new Date(now - 60_000), now).getTime(), now - 60_000);
    });
  });

  describe('lista de brigadistas (CU-05, CU-18)', () => {
    it('filtra por disponibilidad y, con nearLat/nearLon, ordena por distancia', async () => {
      const near = await addBrigadist(pool, 'N-01');
      const far = await addBrigadist(pool, 'N-02');
      await addBrigadist(pool, 'N-03'); // sin ubicación: al final
      await report(far.token, point(19.50, -99.13, '2026-12-09T12:00:00Z'));
      await report(near.token, point(19.433, -99.133, '2026-12-09T12:00:00Z'));

      const list = BrigadistList.parse(
        (await app.request('GET', `/brigadists?availability=AVAILABLE&nearLat=${ZOCALO.latitude}&nearLon=${ZOCALO.longitude}`, { token: admin })).body,
      );
      const ours = list.items.filter((b) => b.callSign.startsWith('N-'));
      assert.deepEqual(ours.map((b) => b.callSign), ['N-01', 'N-02', 'N-03']);
      assert.ok(ours[0]!.distanceMeters! < 100 && ours[1]!.distanceMeters! > 7000);
      assert.equal(ours[2]!.distanceMeters, undefined);
      assert.ok(list.items.every((b) => b.availability === 'AVAILABLE'));
      assert.equal(ours[0]!.online, true);
    });

    it('"sin conexión" a partir de 150 s sin ubicación (E1 §5, H5.6)', async () => {
      const b = await addBrigadist(pool, 'N-05');
      await report(b.token, point(19.433, -99.133, '2026-12-09T12:00:00Z'));
      const onlineAfter = async (ageSeconds: number) => {
        await pool.query(`UPDATE brigadists SET last_location_at = now() - make_interval(secs => $2) WHERE user_id = $1`, [b.id, ageSeconds]);
        const list = BrigadistList.parse((await app.request('GET', '/brigadists', { token: admin })).body);
        return list.items.find((item) => item.callSign === 'N-05')!.online;
      };
      // Un envío del reloj perdido (dos intervalos de 60 s) sigue en línea.
      assert.equal(await onlineAfter(125), true);
      assert.equal(await onlineAfter(155), false);
    });

    it('la TV no recibe displayName; nearLat sin nearLon: 400; el reloj no lista: 403', async () => {
      const tv = await addDisplaySession(pool);
      const response = await app.request('GET', '/brigadists', { token: tv });
      assert.equal(response.status, 200);
      assert.ok(!JSON.stringify(response.body).includes('displayName'));
      assertProblem(await app.request('GET', '/brigadists?nearLat=19', { token: admin }), 400, 'VALIDATION_FAILED');
      const b = await addBrigadist(pool, 'N-04');
      assertProblem(await app.request('GET', '/brigadists', { token: b.token }), 403, 'FORBIDDEN');
    });

    it('distancia haversine: Zócalo – Ángel de la Independencia ≈ 3,4 km', () => {
      const meters = distanceMeters(ZOCALO, { latitude: 19.4270, longitude: -99.1677 });
      assert.ok(meters > 3500 && meters < 3700, String(meters));
    });
  });
});
