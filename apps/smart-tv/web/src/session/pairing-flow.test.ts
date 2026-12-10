// Vinculación de la TV (CU-01, ADR-004): mismos casos que PairingViewModelTest del reloj.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatCode, PairingFlow, PAIRING_MESSAGES } from './pairing-flow.ts';
import type { PairingApi } from './pairing-flow.ts';
import type { ApiResult, PairingClaim } from '../net/api.ts';
import type { PairingCreated, SessionGrant } from '../../../../../shared/contracts/auth.ts';
import { rawFixture, until } from '../test-support/fixtures.ts';

const tvGrant = (): SessionGrant => {
  const grant = rawFixture('session-grant.watch') as SessionGrant;
  return { ...grant, token: 'token-de-la-tv', principal: { sessionId: grant.principal.sessionId, role: 'DISPLAY', deviceType: 'TV' } };
};

/** API falsa: cada llamada toma la siguiente respuesta de su cola (la última se repite). */
function fakeApi(created: ApiResult<PairingCreated>[], claims: ApiResult<PairingClaim>[]) {
  const calls = { created: 0, claims: [] as string[] };
  const api: PairingApi = {
    createPairing: async () => created[Math.min(calls.created++, created.length - 1)]!,
    claimPairing: async (pairingId) => {
      calls.claims.push(pairingId);
      return claims[Math.min(calls.claims.length - 1, claims.length - 1)]!;
    },
  };
  return { api, calls };
}

const code = (n: string): ApiResult<PairingCreated> => ({
  ok: true,
  value: { pairingId: `p-${n}`, code: n, pollSecret: 's'.repeat(32), expiresAt: '2026-12-09T12:05:00.000Z' },
});
const pending: ApiResult<PairingClaim> = { ok: true, value: { status: 'PENDING', expiresAt: '2026-12-09T12:05:00.000Z' } };
const granted = (grant = tvGrant()): ApiResult<PairingClaim> => ({ ok: true, value: { status: 'GRANTED', grant } });
const serverError = (status: number, code: 'PAIRING_EXPIRED' | 'NOT_FOUND' | 'RATE_LIMITED'): ApiResult<never> => ({
  ok: false,
  error: { kind: 'server', status, code, title: code },
});
const offline: ApiResult<never> = { ok: false, error: { kind: 'network', message: 'fetch failed' } };

describe('PairingFlow (TV)', () => {
  it('muestra el código, espera y entrega la sesión al aprobarse', async () => {
    const { api, calls } = fakeApi([code('490788')], [pending, pending, granted()]);
    let grant: SessionGrant | null = null;
    const flow = new PairingFlow(api, (g) => (grant = g), 5);
    flow.start();
    await until('código', () => flow.view.code === '490788');
    assert.equal(flow.view.message, PAIRING_MESSAGES.waiting);
    await until('aprobado', () => grant !== null);
    assert.equal(grant!.token, 'token-de-la-tv');
    assert.equal(calls.claims.length, 3);
    assert.ok(calls.claims.every((id) => id === 'p-490788'));
  });

  it('código caducado (410) o desconocido (404): pide otro', async () => {
    const { api, calls } = fakeApi([code('111111'), code('222222'), code('333333')], [serverError(410, 'PAIRING_EXPIRED'), serverError(404, 'NOT_FOUND'), pending]);
    const flow = new PairingFlow(api, () => {}, 5);
    flow.start();
    await until('tercer código', () => flow.view.code === '333333');
    assert.equal(calls.created, 3);
    flow.stop();
  });

  it('sin red conserva el código y sigue consultando; sin red al pedir, reintenta', async () => {
    const keeps = fakeApi([code('490788')], [offline, offline, granted()]);
    let grant: SessionGrant | null = null;
    const flow = new PairingFlow(keeps.api, (g) => (grant = g), 5);
    flow.start();
    await until('sin conexión con el código a la vista', () => flow.view.message === PAIRING_MESSAGES.offline && flow.view.code === '490788');
    await until('aprobado', () => grant !== null);
    assert.equal(keeps.calls.created, 1, 'el mismo código');

    const retries = fakeApi([offline, offline, code('555555')], [pending]);
    const second = new PairingFlow(retries.api, () => {}, 5);
    second.start();
    await until('código tras reintentar', () => second.view.code === '555555');
    second.stop();
  });

  it('demasiados intentos (429): lo dice y sigue', async () => {
    const { api } = fakeApi([code('490788')], [serverError(429, 'RATE_LIMITED')]);
    const flow = new PairingFlow(api, () => {}, 5);
    flow.start();
    await until('aviso', () => flow.view.message === PAIRING_MESSAGES.rateLimited);
    flow.stop();
  });

  it('una sesión que no es de pantalla (DISPLAY) no se usa: otro código', async () => {
    const watch = rawFixture('session-grant.watch') as SessionGrant;
    const { api, calls } = fakeApi([code('111111'), code('222222')], [granted(watch), pending]);
    let grant: SessionGrant | null = null;
    const flow = new PairingFlow(api, (g) => (grant = g), 5);
    flow.start();
    await until('otro código', () => flow.view.code === '222222');
    assert.equal(grant, null);
    assert.equal(calls.created, 2);
    flow.stop();
  });

  it('detenido, deja de consultar', async () => {
    const { api, calls } = fakeApi([code('490788')], [pending]);
    const flow = new PairingFlow(api, () => {}, 5);
    flow.start();
    await until('código', () => flow.view.code !== null);
    flow.stop();
    const after = calls.claims.length;
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(calls.claims.length <= after + 1);
  });

  it('el código se agrupa de tres en tres', () => {
    assert.equal(formatCode('490788'), '490 788');
  });
});
