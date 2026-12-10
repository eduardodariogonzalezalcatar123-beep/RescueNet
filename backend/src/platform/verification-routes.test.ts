import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import { offlineDeps } from '../../tests/helpers/offline-deps.ts';

async function start(verificationsEnabled: boolean): Promise<{ server: Server; baseUrl: string }> {
  const server = createApp(offlineDeps({ verificationsEnabled })).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${port}/api/v1` };
}

function postLocation(baseUrl: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/vt/location`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const report = { latitude: 19.4326, longitude: -99.1332, source: 'SIMULATED', recordedAt: '2026-12-09T23:20:00Z' };

describe('POST /api/v1/vt/location (VT-03)', () => {
  let server: Server;
  let baseUrl: string;
  before(async () => ({ server, baseUrl } = await start(true)));
  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('responde 204 a un LocationReport válido', async () => {
    const response = await postLocation(baseUrl, report);
    assert.equal(response.status, 204);
  });

  it('responde 400 RFC 9457 con el campo inválido', async () => {
    const response = await postLocation(baseUrl, { ...report, latitude: 120 });
    assert.equal(response.status, 400);
    assert.match(response.headers.get('content-type') ?? '', /application\/problem\+json/);
    const problem = (await response.json()) as { code: string; errors: { path: string }[] };
    assert.equal(problem.code, 'VALIDATION_FAILED');
    assert.deepEqual(problem.errors.map((e) => e.path), ['latitude']);
  });
});

describe('POST /api/v1/vt/location con verificaciones desactivadas', () => {
  let server: Server;
  let baseUrl: string;
  before(async () => ({ server, baseUrl } = await start(false)));
  after(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('no existe (404)', async () => {
    const response = await postLocation(baseUrl, report);
    assert.equal(response.status, 404);
  });
});
