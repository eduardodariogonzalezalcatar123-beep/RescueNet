import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.ts';
import { offlineDeps } from '../../tests/helpers/offline-deps.ts';
import { TV_NOT_BUILT_MESSAGE } from './tv-static.ts';
import { DEFAULT_TV_DIR, loadConfig } from './config.ts';

async function listen(tvDir: string | undefined): Promise<{ server: Server; base: string }> {
  const server = createApp({ ...offlineDeps(), tvDir }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const close = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()));

describe('TV web en /tv (ADR-009, H6-A)', () => {
  let dir: string;
  let server: Server;
  let base: string;

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'rescuenet-tv-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>RescueNet TV</title>');
    writeFileSync(join(dir, 'assets', 'index-abc123.js'), 'console.log("tv")');
    ({ server, base } = await listen(dir));
  });

  after(async () => {
    await close(server);
    rmSync(dir, { recursive: true, force: true });
  });

  it('/tv redirige a /tv/ (las rutas de Vite son relativas a /tv/)', async () => {
    const response = await fetch(`${base}/tv`, { redirect: 'manual' });
    assert.ok([301, 302].includes(response.status), `estado ${response.status}`);
    assert.equal(response.headers.get('location'), '/tv/');
  });

  it('/tv/ entrega index.html sin caché', async () => {
    const response = await fetch(`${base}/tv/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.match(await response.text(), /RescueNet TV/);
  });

  it('los archivos con hash de assets/ llevan caché larga', async () => {
    const response = await fetch(`${base}/tv/assets/index-abc123.js`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  });

  it('un archivo que no existe: 404, y la API sigue respondiendo', async () => {
    assert.equal((await fetch(`${base}/tv/assets/no-existe.js`)).status, 404);
    assert.equal((await fetch(`${base}/api/v1/health`)).status, 200);
  });

  it('sin compilar: 404 con el comando que falta', async () => {
    const missing = await listen(join(dir, 'no-compilada'));
    try {
      const response = await fetch(`${missing.base}/tv/`);
      assert.equal(response.status, 404);
      assert.equal(await response.text(), TV_NOT_BUILT_MESSAGE);
    } finally {
      await close(missing.server);
    }
  });

  it('la carpeta se configura con RESCUENET_TV_DIR; por omisión, la compilación del repositorio', () => {
    const env = { DATABASE_URL: 'postgres://x@y/z' };
    assert.equal(loadConfig(env).tvDir, DEFAULT_TV_DIR);
    assert.match(DEFAULT_TV_DIR, /apps[\\/]smart-tv[\\/]web[\\/]dist$/);
    assert.equal(loadConfig({ ...env, RESCUENET_TV_DIR: '/srv/tv' }).tvDir, '/srv/tv');
  });
});
