import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HealthResponse } from './health.ts';

describe('contrato HealthResponse', () => {
  it('acepta una respuesta válida', () => {
    const parsed = HealthResponse.parse({ status: 'ok', serverTime: '2026-12-09T18:42:07.512Z' });
    assert.equal(parsed.status, 'ok');
  });

  it('rechaza un status distinto de "ok"', () => {
    assert.equal(HealthResponse.safeParse({ status: 'down', serverTime: '2026-12-09T18:42:07.512Z' }).success, false);
  });

  it('rechaza una fecha que no es ISO 8601 en UTC', () => {
    for (const serverTime of ['ayer', '2026-12-09', '2026-12-09T18:42:07+06:00']) {
      assert.equal(HealthResponse.safeParse({ status: 'ok', serverTime }).success, false, serverTime);
    }
  });
});
