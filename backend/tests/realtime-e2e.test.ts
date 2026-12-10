// Salida de H3: la demo por HTTP con clientes Socket.IO reales de cada rol, contra
// PostgreSQL real. Verifica qué evento llega a qué sala, qué NO llega, privacidad
// de la TV (R-05), versiones crecientes (ADR-010), latencia (RNF-01) y la
// resincronización tras una desconexión (ADR-002, CU-S1).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import { createServices } from '../src/services.ts';
import { RealtimeEvents } from '../../shared/contracts/realtime.ts';
import type { RealtimeEventName } from '../../shared/contracts/realtime.ts';
import { OperationsSnapshot } from '../../shared/contracts/incidents.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { TestApp } from './helpers/http-app.ts';
import { addAdmin, addBrigadist, addDisplaySession, incidentBody } from './helpers/fixtures.ts';
import { TestSocket } from './helpers/socket-client.ts';
import type { ReceivedEvent } from './helpers/socket-client.ts';

/** RNF-01: menos de 2 s de punta a punta en red local. */
const MAX_LATENCY_MS = 2000;

describe('tiempo real de punta a punta (PostgreSQL y Socket.IO reales)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let app: TestApp;
  let admin: string;
  let tvToken: string;
  let alpha: Awaited<ReturnType<typeof addBrigadist>>;
  let bravo: Awaited<ReturnType<typeof addBrigadist>>;
  const sockets: TestSocket[] = [];

  async function connect(token: string): Promise<TestSocket> {
    const socket = new TestSocket(app.origin, { token, protocol: 1 });
    sockets.push(socket);
    await socket.connected();
    return socket;
  }

  before(async () => {
    pool = await createEmptyTestDatabase('realtime');
    await runMigrations(pool);
    admin = (await addAdmin(pool)).token;
    tvToken = await addDisplaySession(pool);
    alpha = await addBrigadist(pool, 'R-01');
    bravo = await addBrigadist(pool, 'R-02');
    // Estas pruebas envían varios puntos seguidos; el límite de H5-E2 se prueba aparte.
    app = await startApp(createServices(pool, { tracking: { minReportIntervalMs: 0 } }));
  });
  after(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
    await pool?.end();
  });

  const post = (path: string, token: string, body: object) => app.request('POST', path, { token, body });
  const stage = (id: string, token: string, body: object) => post(`/incidents/${id}/stage`, token, body);

  /** Todas las cargas cumplen su contrato y llegan antes de MAX_LATENCY_MS desde su serverTime. */
  function assertContractAndLatency(events: ReceivedEvent[], label: string) {
    for (const { event, payload, receivedAt } of events) {
      assert.ok(event in RealtimeEvents, `${label}: evento desconocido ${event}`);
      RealtimeEvents[event as RealtimeEventName].parse(payload);
      const latency = receivedAt - Date.parse(payload.serverTime);
      assert.ok(latency < MAX_LATENCY_MS, `${label}: ${event} tardó ${latency} ms`);
    }
  }

  const changesOf = (events: ReceivedEvent[], incidentId: string) =>
    events
      .filter((e) => e.event.startsWith('incident.') && e.payload.incident.id === incidentId)
      .map((e) => (e.event === 'incident.registered' ? 'REGISTERED' : e.payload.change));

  it('la demo completa: cada sala recibe lo suyo y nada más', async () => {
    const adminSocket = await connect(admin);
    const tv = await connect(tvToken);
    const watchA = await connect(alpha.token);
    const watchB = await connect(bravo.token);

    // D1: alta. Al recibir el evento, el incidente ya está confirmado en la base (RT-04).
    const body = incidentBody();
    const id = body.id;
    const sentAt = Date.now();
    await post('/incidents', admin, body);
    const registered = await adminSocket.waitFor('incident.registered', (p) => p.incident.id === id);
    assert.ok(registered.receivedAt - sentAt < MAX_LATENCY_MS, 'de la petición al evento, menos de 2 s');
    const { rowCount } = await pool.query('SELECT 1 FROM incidents WHERE id = $1', [id]);
    assert.equal(rowCount, 1);

    // D2: asignación a R-01; luego sube a crítico mientras está asignado.
    await post(`/incidents/${id}/assignment`, admin, { brigadistId: alpha.id });
    await watchA.waitFor('mission.assigned', (p) => p.mission.incidentId === id);
    await app.request('PATCH', `/incidents/${id}`, { token: admin, body: { priorityCode: 'CRITICAL' } });

    // D3 y D4: el reloj acepta y avanza, con ubicación en paralelo.
    for (const target of ['ACCEPTED', 'EN_ROUTE', 'ON_SITE', 'CONTROLLED']) {
      await stage(id, alpha.token, { target });
      await post('/me/location', alpha.token, {
        latitude: 19.43, longitude: -99.13, source: 'SIMULATED', recordedAt: new Date().toISOString(),
      });
    }
    // D5: cierre.
    await stage(id, admin, { target: 'CLOSED' });

    // Marca final: una asignación nueva a cada reloj. Socket.IO conserva el orden en
    // cada conexión, así que al recibirla ya llegó todo lo anterior.
    const marker = incidentBody();
    await post('/incidents', admin, marker);
    await post(`/incidents/${marker.id}/assignment`, admin, { brigadistId: bravo.id });
    await Promise.all([
      adminSocket.waitFor('incident.changed', (p) => p.incident.id === marker.id && p.change === 'ASSIGNED'),
      tv.waitFor('incident.changed', (p) => p.incident.id === marker.id && p.change === 'ASSIGNED'),
      watchB.waitFor('mission.assigned', (p) => p.mission.incidentId === marker.id),
    ]);
    await stage(marker.id, admin, { target: 'CANCELLED', reason: 'Fin de la prueba' });
    await watchB.waitFor('mission.ended', (p) => p.incidentId === marker.id);
    const markerA = incidentBody();
    await post('/incidents', admin, markerA);
    await post(`/incidents/${markerA.id}/assignment`, admin, { brigadistId: alpha.id });
    await watchA.waitFor('mission.assigned', (p) => p.mission.incidentId === markerA.id);

    // ── Administrador y TV: la misma secuencia de cambios del incidente ──
    const expectedChanges = ['REGISTERED', 'ASSIGNED', 'UPDATED', 'ACCEPTED', 'STAGE_CHANGED', 'STAGE_CHANGED', 'STAGE_CHANGED', 'CLOSED'];
    assert.deepEqual(changesOf(adminSocket.events, id), expectedChanges);
    assert.deepEqual(changesOf(tv.events, id), expectedChanges);

    // Versiones estrictamente crecientes (ADR-010).
    const versions = adminSocket.events.filter((e) => e.event.startsWith('incident.') && e.payload.incident.id === id)
      .map((e) => e.payload.incident.version);
    assert.deepEqual(versions, [1, 2, 3, 4, 5, 6, 7, 8]);

    // "Subió a crítico" (E7 §4): previousPriorityCode en el UPDATED.
    const updated = adminSocket.events.find((e) => e.event === 'incident.changed' && e.payload.change === 'UPDATED')!;
    assert.equal(updated.payload.previousPriorityCode, 'HIGH');
    assert.equal(updated.payload.incident.priorityCode, 'CRITICAL');

    // Disponibilidad y ubicación de R-01 en las salas de operación.
    for (const socket of [adminSocket, tv]) {
      const availability = socket.events.filter((e) => e.event === 'brigadist.changed' && e.payload.brigadist.id === alpha.id)
        .map((e) => e.payload.brigadist.availability);
      assert.deepEqual(availability.slice(0, 2), ['ON_MISSION', 'AVAILABLE']);
      assert.equal(socket.events.filter((e) => e.event === 'brigadist.location' && e.payload.brigadistId === alpha.id).length, 4);
    }

    // ── Privacidad (R-05): la TV recibe todo lo operativo, nunca nombres ──
    assert.ok(tv.events.length > 0);
    assert.ok(!tv.events.some((e) => JSON.stringify(e.payload).includes('displayName')), 'la TV recibió un displayName');
    assert.equal(
      adminSocket.events.find((e) => e.event === 'incident.changed' && e.payload.change === 'ASSIGNED')!.payload.incident.assignedBrigadist.displayName,
      'Brigadista R-01',
    );
    // Ni la TV ni el administrador reciben eventos mission.*.
    for (const socket of [adminSocket, tv]) assert.ok(!socket.events.some((e) => e.event.startsWith('mission.')));

    // ── Reloj de R-01: solo su misión ──
    const missionEvents = watchA.events.filter((e) => e.payload.mission?.incidentId === id || e.payload.incidentId === id);
    assert.deepEqual(
      missionEvents.map((e) => `${e.event}${e.payload.change ? `:${e.payload.change}` : ''}`),
      [
        'mission.assigned',
        'mission.changed:UPDATED',
        'mission.changed:ACCEPTED',
        'mission.changed:STAGE_CHANGED',
        'mission.changed:STAGE_CHANGED',
        'mission.changed:STAGE_CHANGED',
        'mission.ended',
      ],
    );
    const ended = missionEvents.at(-1)!.payload;
    assert.equal(ended.reason, 'CLOSED');
    assert.equal(ended.incidentVersion, 8);
    assert.equal(ended.brigadist.availability, 'AVAILABLE');
    assert.deepEqual(missionEvents.slice(1, -1).map((e) => e.payload.mission.version), [3, 4, 5, 6, 7]);
    assert.ok(!watchA.events.some((e) => !e.event.startsWith('mission.')), 'el reloj solo recibe mission.*');

    // ── Reloj de R-02: nada del incidente de R-01 ──
    assert.ok(!watchB.events.some((e) => JSON.stringify(e.payload).includes(id)), 'R-02 vio la misión de R-01');
    assert.deepEqual(watchB.events.map((e) => e.event), ['mission.assigned', 'mission.ended']);

    for (const [socket, label] of [[adminSocket, 'admin'], [tv, 'tv'], [watchA, 'R-01'], [watchB, 'R-02']] as const) {
      assertContractAndLatency(socket.events, label);
    }

    // Deja a R-01 libre para la siguiente prueba.
    await stage(markerA.id, admin, { target: 'CANCELLED', reason: 'Fin de la prueba' });
  });

  it('rechazo: la TV y el administrador ven REJECTED ("necesita reasignación"); el reloj, mission.ended', async () => {
    const adminSocket = await connect(admin);
    const watchA = await connect(alpha.token);
    const body = incidentBody();
    await post('/incidents', admin, body);
    await post(`/incidents/${body.id}/assignment`, admin, { brigadistId: alpha.id });
    await stage(body.id, alpha.token, { target: 'REJECTED', reason: 'TOO_FAR' });
    const [changed, ended] = await Promise.all([
      adminSocket.waitFor('incident.changed', (p) => p.incident.id === body.id && p.change === 'REJECTED'),
      watchA.waitFor('mission.ended', (p) => p.incidentId === body.id),
    ]);
    assert.equal(changed.payload.incident.stage, 'REJECTED');
    assert.equal(changed.payload.incident.assignedBrigadist, null);
    assert.equal(ended.payload.reason, 'REJECTED');
  });

  it('apoyo (H7): admins, TV (sin nombres) y el reloj reciben support.* y el contador nuevo', async () => {
    const adminSocket = await connect(admin);
    const tv = await connect(tvToken);
    const watchA = await connect(alpha.token);
    const watchB = await connect(bravo.token);
    const body = incidentBody();
    await post('/incidents', admin, body);
    await post(`/incidents/${body.id}/assignment`, admin, { brigadistId: bravo.id });
    await stage(body.id, bravo.token, { target: 'ACCEPTED' });

    const created = await post(`/incidents/${body.id}/support-requests`, bravo.token, { supportType: 'MEDICAL' });
    assert.equal(created.status, 201);
    const forRequest = (p: { supportRequest: { id: string } }) => p.supportRequest.id === created.body.id;
    const [toAdmin, toTv, toWatch, counter, mission] = await Promise.all([
      adminSocket.waitFor('support.requested', forRequest),
      tv.waitFor('support.requested', forRequest),
      watchB.waitFor('support.requested', forRequest),
      tv.waitFor('incident.changed', (p) => p.incident.id === body.id && p.change === 'SUPPORT_CHANGED'),
      watchB.waitFor('mission.changed', (p) => p.mission.incidentId === body.id && p.change === 'SUPPORT_CHANGED'),
    ]);
    assertContractAndLatency([toAdmin, toTv, toWatch, counter, mission], 'apoyo');
    assert.equal(toAdmin.payload.supportRequest.brigadist.displayName, 'Brigadista R-02');
    assert.ok(!JSON.stringify([toTv.payload, counter.payload]).includes('displayName'), 'TV sin nombres (R-05)');
    assert.equal(counter.payload.incident.pendingSupportCount, 1);
    assert.equal(mission.payload.mission.supportRequests.length, 1);

    assert.equal((await post(`/support-requests/${created.body.id}/resolve`, admin, {})).status, 200);
    const [resolvedTv, resolvedWatch] = await Promise.all([
      tv.waitFor('support.resolved', forRequest),
      watchB.waitFor('support.resolved', forRequest),
    ]);
    assert.equal(resolvedTv.payload.supportRequest.status, 'RESOLVED');
    assert.equal(resolvedWatch.payload.supportRequest.status, 'RESOLVED');
    // El reloj de otro brigadista no recibe nada de este apoyo.
    assert.ok(!watchA.events.some((e) => e.event.startsWith('support.') || e.payload.mission?.incidentId === body.id));
    // Deja a R-02 libre para las pruebas siguientes.
    assert.equal((await stage(body.id, admin, { target: 'CANCELLED', reason: 'Fin de la prueba' })).status, 200);
  });

  it('resincronización: la TV desconectada pierde eventos, la foto inicial la pone al día y sigue en vivo', async () => {
    const body = incidentBody();
    await post('/incidents', admin, body);
    await post(`/incidents/${body.id}/assignment`, admin, { brigadistId: bravo.id });

    const tv = await connect(tvToken);
    tv.close();
    // Mientras la TV está desconectada, el incidente avanza: esos eventos se pierden (E7 §6).
    await stage(body.id, bravo.token, { target: 'ACCEPTED' });
    await stage(body.id, bravo.token, { target: 'EN_ROUTE' });

    // Al reconectar: suscribirse, pedir la foto y aplicar solo eventos con versión mayor (E7 §5).
    const again = await connect(tvToken);
    const snapshot = OperationsSnapshot.parse((await app.request('GET', '/snapshot/operations', { token: tvToken })).body);
    const known = snapshot.incidents.find((i) => i.id === body.id)!;
    assert.equal(known.stage, 'EN_ROUTE');
    assert.equal(known.version, 4);

    await stage(body.id, bravo.token, { target: 'ON_SITE' });
    const live = await again.waitFor('incident.changed', (p) => p.incident.id === body.id);
    assert.equal(live.payload.incident.stage, 'ON_SITE');
    assert.ok(live.payload.incident.version > known.version, 'el evento en vivo es más nuevo que la foto');
    await stage(body.id, admin, { target: 'CANCELLED', reason: 'Fin de la prueba' });
  });
});
