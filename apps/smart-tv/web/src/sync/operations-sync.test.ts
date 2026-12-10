// Sincronización de la TV (E7 §5, CU-S1): los mismos casos que OperationsSyncTest de core:sync.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OperationsSync } from './operations-sync.ts';
import type { OperationsEvent } from './operations-state.ts';
import type { ApiResult } from '../net/api.ts';
import type { OperationsSnapshot } from '../../../../../shared/contracts/incidents.ts';
import { deferred, eventFixture, FakeConnection, snapshotFixture, until } from '../test-support/fixtures.ts';

const INCIDENT = '00000000-0000-4000-8000-000000000005';

/** Cada llamada a la foto queda en espera hasta que la prueba la resuelve. */
function setup(onEvent?: (event: OperationsEvent) => void) {
  const connection = new FakeConnection();
  const requests: ReturnType<typeof deferred<ApiResult<OperationsSnapshot>>>[] = [];
  const sync = new OperationsSync({
    connection,
    fetchSnapshot: () => {
      const request = deferred<ApiResult<OperationsSnapshot>>();
      requests.push(request);
      return request.promise;
    },
    retryDelayMs: 10,
    onEvent,
  });
  sync.start();
  return { connection, requests, sync };
}

const ok = (value: OperationsSnapshot): ApiResult<OperationsSnapshot> => ({ ok: true, value });

describe('OperationsSync (E7 §5)', () => {
  it('los eventos que llegan durante la foto se aplican después; los viejos se descartan', async () => {
    const { connection, requests, sync } = setup();
    connection.setState({ kind: 'connected' });
    assert.equal(sync.view.status.kind, 'syncing');

    // Mientras la foto viaja: la versión 3 (nueva) y la 2 (vieja respecto de la foto, que trae la 4).
    connection.emit(eventFixture('incident.changed', 'rt.incident-changed.updated', (raw) => (raw.incident.version = 5)));
    connection.emit(eventFixture('incident.changed', 'rt.incident-changed.assigned'));
    requests[0]!.resolve(ok(snapshotFixture()));
    await until('en vivo', () => sync.view.status.kind === 'live');

    const incident = sync.view.data!.incidents.get(INCIDENT)!;
    assert.equal(incident.version, 5);
    assert.equal(incident.stage, 'ASSIGNED');
  });

  it('cada reconexión vuelve a pedir la foto', async () => {
    const { connection, requests, sync } = setup();
    connection.setState({ kind: 'connected' });
    requests[0]!.resolve(ok(snapshotFixture()));
    await until('en vivo', () => sync.view.status.kind === 'live');

    connection.setState({ kind: 'disconnected', reason: 'transport close' });
    assert.deepEqual(sync.view.status, { kind: 'offline', reason: 'transport close' });
    assert.ok(sync.view.data, 'sin conexión se sigue mostrando lo último conocido');

    connection.setState({ kind: 'connected' });
    assert.equal(requests.length, 2);
    requests[1]!.resolve(ok({ ...snapshotFixture(), incidents: [] }));
    await until('en vivo otra vez', () => sync.view.status.kind === 'live');
    assert.equal(sync.view.data!.incidents.size, 0);
  });

  it('una foto que llega tarde de una conexión anterior se ignora', async () => {
    const { connection, requests, sync } = setup();
    connection.setState({ kind: 'connected' });
    connection.setState({ kind: 'disconnected', reason: 'ping timeout' });
    connection.setState({ kind: 'connected' });
    requests[0]!.resolve(ok(snapshotFixture())); // de la primera conexión
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sync.view.status.kind, 'syncing');
    assert.equal(sync.view.data, null);

    requests[1]!.resolve(ok({ ...snapshotFixture(), incidents: [] }));
    await until('en vivo', () => sync.view.status.kind === 'live');
    assert.equal(sync.view.data!.incidents.size, 0);
  });

  it('un evento ilegible provoca una resincronización completa', async () => {
    const { connection, requests, sync } = setup();
    connection.setState({ kind: 'connected' });
    requests[0]!.resolve(ok(snapshotFixture()));
    await until('en vivo', () => sync.view.status.kind === 'live');

    connection.emitMalformed('incident.changed');
    assert.equal(requests.length, 2);
    assert.equal(sync.view.status.kind, 'syncing');
  });

  it('una foto fallida se reintenta sola', async () => {
    const { connection, requests, sync } = setup();
    connection.setState({ kind: 'connected' });
    requests[0]!.resolve({ ok: false, error: { kind: 'network', message: 'fetch failed' } });
    await until('reintentando', () => sync.view.status.kind === 'retrying');
    await until('segundo intento', () => requests.length === 2);
    requests[1]!.resolve(ok(snapshotFixture()));
    await until('en vivo', () => sync.view.status.kind === 'live');
  });

  it('sesión rechazada o 401 en la foto: hay que volver a emparejar', async () => {
    const rejected = setup();
    rejected.connection.setState({ kind: 'rejected', code: 'UNAUTHENTICATED', message: 'Sesión no válida' });
    assert.equal(rejected.sync.view.status.kind, 'session-lost');

    const unauthorized = setup();
    unauthorized.connection.setState({ kind: 'connected' });
    unauthorized.requests[0]!.resolve({
      ok: false,
      error: { kind: 'server', status: 401, code: 'UNAUTHENTICATED', title: 'Sesión no válida' },
    });
    await until('sesión perdida', () => unauthorized.sync.view.status.kind === 'session-lost');
    assert.equal(unauthorized.requests.length, 1, 'no se reintenta');
  });

  it('la hora del servidor de la foto y de cada evento corrige el desfase', async () => {
    const { connection, requests, sync } = setup();
    connection.setState({ kind: 'connected' });
    requests[0]!.resolve(ok(snapshotFixture())); // serverTime 12:00:19
    await until('en vivo', () => sync.view.status.kind === 'live');
    const expected = Date.parse('2026-12-09T12:00:19.000Z') - Date.now();
    assert.ok(Math.abs(sync.clock.offsetMs - expected) < 1_000);

    const receivedAt = Date.parse('2026-12-09T12:00:00.000Z'); // el reloj local va 15 s atrasado
    connection.emit(eventFixture('incident.changed', 'rt.incident-changed.updated', (raw) => (raw.incident.version = 6)), receivedAt);
    assert.equal(sync.clock.offsetMs, 15_000);
  });

  it('los avisos solo ven eventos recibidos, nunca la foto (E7 §4)', async () => {
    const seen: string[] = [];
    const { connection, requests, sync } = setup((event) => {
      seen.push(`${event.name} ${'incident' in event.payload ? event.payload.incident.version : ''}`);
    });
    connection.setState({ kind: 'connected' });
    connection.emit(eventFixture('incident.changed', 'rt.incident-changed.updated', (raw) => (raw.incident.version = 5)));
    requests[0]!.resolve(ok(snapshotFixture()));
    await until('en vivo', () => sync.view.status.kind === 'live');
    connection.emit(eventFixture('incident.changed', 'rt.incident-changed.updated', (raw) => (raw.incident.version = 6)));
    assert.deepEqual(seen, ['incident.changed 5', 'incident.changed 6'], 'la foto (versión 4) no genera avisos');
  });
});
