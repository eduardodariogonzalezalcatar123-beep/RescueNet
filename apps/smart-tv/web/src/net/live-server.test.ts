// Prueba contra el servidor real (Docker), como LiveServerTest de core:sync. Se omite si no
// se indica el servidor:
//   RESCUENET_IT_SERVER=http://127.0.0.1:3000 SEED_DEMO_PASSWORD=… npm test -w apps/smart-tv/web
// Crea un incidente de simulación y lo cancela al terminar.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { RescueNetApi } from './api.ts';
import { SocketRealtime } from './realtime.ts';
import { OperationsSync } from '../sync/operations-sync.ts';
import { until } from '../test-support/fixtures.ts';

const SERVER = process.env.RESCUENET_IT_SERVER;
const PASSWORD = process.env.SEED_DEMO_PASSWORD;

async function admin(method: string, path: string, body?: unknown, token?: string) {
  const response = await fetch(`${SERVER}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}

describe('TV contra el servidor real', { skip: !SERVER || !PASSWORD ? 'sin RESCUENET_IT_SERVER y SEED_DEMO_PASSWORD' : false }, () => {
  it('se vincula, sincroniza sin nombres, recibe un incidente en vivo y pierde la sesión al cerrarla', async () => {
    const login = await admin('POST', '/auth/login', { username: 'admin', password: PASSWORD });
    assert.equal(login.status, 200);
    const adminToken: string = login.body.token;
    let tvToken: string | null = null;
    const tvApi = new RescueNetApi({ baseUrl: SERVER, token: () => tvToken });
    let realtime: SocketRealtime | undefined;
    const incidentId = randomUUID();
    try {
      // Vinculación (ADR-004): la TV pide código, el administrador lo aprueba sin brigadista.
      const pairing = await tvApi.createPairing();
      assert.ok(pairing.ok);
      assert.equal((await admin('POST', '/pairing/approve', { code: pairing.value.code }, adminToken)).status, 200);
      const claim = await tvApi.claimPairing(pairing.value.pairingId, pairing.value.pollSecret);
      assert.ok(claim.ok && claim.value.status === 'GRANTED');
      assert.equal(claim.value.grant.principal.role, 'DISPLAY');
      tvToken = claim.value.grant.token;

      realtime = new SocketRealtime({ baseUrl: SERVER, token: tvToken });
      const sync = new OperationsSync({ connection: realtime, fetchSnapshot: () => tvApi.operationsSnapshot() });
      sync.start();
      realtime.connect();
      await until('en vivo', () => sync.view.status.kind === 'live', 10_000);
      assert.ok(!JSON.stringify([...sync.view.data!.brigadists.values()]).includes('displayName'), 'la TV no recibe nombres (R-05)');

      // El servidor emite tras el COMMIT, a veces antes de terminar la respuesta: se mide desde el envío.
      const sentAt = Date.now();
      const created = await admin('POST', '/incidents', {
        id: incidentId,
        typeCode: 'FIRE',
        priorityCode: 'HIGH',
        description: 'Simulación: prueba de la TV contra el servidor (H6.2)',
        location: { latitude: 19.4326, longitude: -99.1332, reference: 'Zócalo (simulación)' },
      }, adminToken);
      assert.equal(created.status, 201);
      await until('incidente en la TV', () => sync.view.data!.incidents.has(incidentId), 5_000);
      const latencyMs = Date.now() - sentAt;
      assert.ok(latencyMs < 2_000, `RNF-01: ${latencyMs} ms`);
      console.log(`incidente ${created.body.folio} en la TV ${latencyMs} ms después de enviar el alta`);

      assert.equal((await admin('POST', `/incidents/${incidentId}/stage`, { target: 'CANCELLED', reason: 'Simulación: fin de la prueba de la TV' }, adminToken)).status, 200);
      await until('cancelado: sale del tablero', () => !sync.view.data!.incidents.has(incidentId), 5_000);

      // Se cierra la sesión de la TV: el servidor corta el socket y la TV vuelve a pedir código.
      assert.equal((await admin('POST', '/auth/logout', {}, tvToken)).status, 204);
      await until('sesión perdida', () => sync.view.status.kind === 'session-lost', 10_000);
    } finally {
      realtime?.close();
      await admin('POST', `/incidents/${incidentId}/stage`, { target: 'CANCELLED', reason: 'Simulación: limpieza de la prueba de la TV' }, adminToken);
      await admin('POST', '/auth/logout', {}, adminToken);
    }
  });
});
