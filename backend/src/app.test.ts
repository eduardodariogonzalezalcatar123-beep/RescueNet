import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.ts';
import { offlineDeps } from '../tests/helpers/offline-deps.ts';
import { HealthResponse } from '../../shared/contracts/health.ts';

describe('GET /api/v1/health', () => {
  let server: Server;
  let baseUrl: string;

  before(async () => {
    server = createApp(offlineDeps()).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;
  });

  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('responde 200 y cumple el contrato HealthResponse', async () => {
    const before = Date.now();
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);

    // Validación en ejecución contra el contrato compartido (shared/contracts).
    const body = HealthResponse.parse(await response.json());
    assert.equal(body.status, 'ok');
    assert.ok(Math.abs(Date.parse(body.serverTime) - before) < 5_000, 'serverTime debe ser la hora actual');
  });

  it('no expone la cabecera X-Powered-By', async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.headers.get('x-powered-by'), null);
  });
});
