// Cliente REST de la TV contra un fetch falso: rutas, token y validación del contrato.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSessionLost, RescueNetApi } from './api.ts';
import { rawFixture } from '../test-support/fixtures.ts';

interface Call {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

function fakeFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const PENDING = { status: 'PENDING', expiresAt: '2026-12-09T12:05:00.000Z' };

describe('RescueNetApi (TV)', () => {
  it('pide un código de TV, sin token', async () => {
    const { fetch, calls } = fakeFetch(201, rawFixture('pairing-created'));
    const result = await new RescueNetApi({ baseUrl: 'http://servidor:3000/', fetch }).createPairing();
    assert.ok(result.ok);
    assert.equal(calls[0]!.url, 'http://servidor:3000/api/v1/pairing');
    assert.deepEqual(calls[0]!.body, { deviceType: 'TV' });
    assert.equal(calls[0]!.headers.Authorization, undefined);
  });

  it('claim: 202 pendiente; 200 entrega la sesión', async () => {
    const pending = await new RescueNetApi({ fetch: fakeFetch(202, PENDING).fetch }).claimPairing('p', 's');
    assert.deepEqual(pending, { ok: true, value: { status: 'PENDING', expiresAt: PENDING.expiresAt } });

    const { fetch, calls } = fakeFetch(200, rawFixture('session-grant.watch'));
    const granted = await new RescueNetApi({ fetch }).claimPairing('id con espacio', 'secreto');
    assert.ok(granted.ok && granted.value.status === 'GRANTED');
    assert.equal(calls[0]!.url, '/api/v1/pairing/id%20con%20espacio/claim');
    assert.deepEqual(calls[0]!.body, { pollSecret: 'secreto' });
  });

  it('la foto lleva el token de la TV', async () => {
    const { fetch, calls } = fakeFetch(200, rawFixture('operations-snapshot.display'));
    const result = await new RescueNetApi({ fetch, token: () => 'token-de-la-tv' }).operationsSnapshot();
    assert.ok(result.ok);
    assert.equal(calls[0]!.headers.Authorization, 'Bearer token-de-la-tv');
  });

  it('errores: Problem del servidor, sesión perdida, fuera de contrato y sin red', async () => {
    const problem = { type: '/problems/unauthenticated', title: 'Sesión no válida', status: 401, code: 'UNAUTHENTICATED' };
    const lost = await new RescueNetApi({ fetch: fakeFetch(401, problem).fetch }).operationsSnapshot();
    assert.ok(!lost.ok && isSessionLost(lost.error));

    const gone = await new RescueNetApi({ fetch: fakeFetch(410, undefined).fetch }).claimPairing('p', 's');
    assert.deepEqual(gone, { ok: false, error: { kind: 'server', status: 410, code: null, title: 'HTTP 410' } });

    const invalid = await new RescueNetApi({ fetch: fakeFetch(200, { incidents: 'no' }).fetch }).operationsSnapshot();
    assert.ok(!invalid.ok && invalid.error.kind === 'invalid');

    const offline = await new RescueNetApi({
      fetch: (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch,
    }).catalogs();
    assert.deepEqual(offline, { ok: false, error: { kind: 'network', message: 'fetch failed' } });
  });
});
