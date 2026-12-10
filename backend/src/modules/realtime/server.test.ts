import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server } from 'socket.io';
import { createRealtime } from './server.ts';
import { DomainBus } from '../../platform/bus.ts';

// Cliente mínimo de Engine.IO v4 por long-polling, para probar sin dependencias.
// Paquetes: "0" open, "40" connect, "44" connect_error, "42" evento; separador \x1e.
class PollingClient {
  private sid = '';
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async open(): Promise<void> {
    const first = await this.get();
    assert.ok(first.startsWith('0'), `se esperaba paquete open, llegó: ${first}`);
    this.sid = (JSON.parse(first.slice(1)) as { sid: string }).sid;
  }

  async send(packet: string): Promise<void> {
    const response = await fetch(`${this.url()}&sid=${this.sid}`, { method: 'POST', body: packet });
    assert.equal(await response.text(), 'ok');
  }

  /** Espera la siguiente tanda de paquetes (long-poll). */
  async receive(): Promise<string[]> {
    return (await this.get()).split('\x1e');
  }

  private async get(): Promise<string> {
    const sid = this.sid ? `&sid=${this.sid}` : '';
    return (await fetch(`${this.url()}${sid}`)).text();
  }

  private url(): string {
    return `${this.baseUrl}/socket.io/?EIO=4&transport=polling`;
  }
}

async function startServer(verificationsEnabled: boolean): Promise<{ io: Server; baseUrl: string }> {
  const httpServer = createServer();
  // Solo el token "valid" es una sesión válida en estas pruebas.
  const io = createRealtime(httpServer, {
    verificationsEnabled,
    bus: new DomainBus(),
    authenticate: async (token) =>
      token === 'valid'
        ? { sessionId: '00000000-0000-4000-8000-000000000001', role: 'DISPLAY', deviceType: 'TV' }
        : undefined,
  });
  httpServer.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => httpServer.once('listening', resolve));
  const { port } = httpServer.address() as AddressInfo;
  return { io, baseUrl: `http://127.0.0.1:${port}` };
}

function connectErrorCode(packet: string | undefined, namespacePrefix: string): string {
  assert.ok(packet !== undefined && packet.startsWith(`44${namespacePrefix}`), `se esperaba connect_error, llegó: ${packet}`);
  const payload = JSON.parse(packet.slice(2 + namespacePrefix.length)) as { data: { code: string } };
  return payload.data.code;
}

describe('Socket.IO: espacio de nombres principal', () => {
  let io: Server;
  let baseUrl: string;
  before(async () => ({ io, baseUrl } = await startServer(false)));
  after(() => new Promise<void>((resolve) => void io.close(() => resolve())));

  it('rechaza con UNAUTHENTICATED sin token o con un token inválido', async () => {
    for (const auth of ['{"protocol":1}', '{"protocol":1,"token":""}', '{"protocol":1,"token":"otro"}']) {
      const client = new PollingClient(baseUrl);
      await client.open();
      await client.send(`40${auth}`);
      const [packet] = await client.receive();
      assert.equal(connectErrorCode(packet, ''), 'UNAUTHENTICATED', auth);
    }
  });

  it('acepta una sesión válida con protocol 1 (número o texto)', async () => {
    for (const auth of ['{"protocol":1,"token":"valid"}', '{"protocol":"1","token":"valid"}']) {
      const client = new PollingClient(baseUrl);
      await client.open();
      await client.send(`40${auth}`);
      const [packet] = await client.receive();
      assert.ok(packet?.startsWith('40{'), `se esperaba connect, llegó: ${packet} (${auth})`);
    }
  });

  it('rechaza con UNSUPPORTED_PROTOCOL si falta o no coincide la versión', async () => {
    for (const auth of ['', '{"protocol":2}', '{"protocol":"2"}', '{"protocol":"01"}', '{"protocol":true}']) {
      const client = new PollingClient(baseUrl);
      await client.open();
      await client.send(`40${auth}`);
      const [packet] = await client.receive();
      assert.equal(connectErrorCode(packet, ''), 'UNSUPPORTED_PROTOCOL', auth);
    }
  });

  it('no expone /vt si las verificaciones están desactivadas', async () => {
    const client = new PollingClient(baseUrl);
    await client.open();
    await client.send('40/vt,{"protocol":1}');
    const [packet] = await client.receive();
    assert.ok(packet?.startsWith('44/vt,'), `se esperaba rechazo, llegó: ${packet}`);
  });
});

describe('Socket.IO: espacio de nombres de verificación /vt (VT-02)', () => {
  let io: Server;
  let baseUrl: string;
  before(async () => ({ io, baseUrl } = await startServer(true)));
  after(() => new Promise<void>((resolve) => void io.close(() => resolve())));

  it('acepta protocol "1" como texto (así lo envía el cliente Java 2.x)', async () => {
    const client = new PollingClient(baseUrl);
    await client.open();
    await client.send('40/vt,{"protocol":"1"}');
    const [connected] = await client.receive();
    assert.ok(connected?.startsWith('40/vt,'), `se esperaba connect, llegó: ${connected}`);
  });

  it('acepta protocol 1 y emite vt.tick con seq y serverTime', async () => {
    const client = new PollingClient(baseUrl);
    await client.open();
    await client.send('40/vt,{"protocol":1}');
    const [connected] = await client.receive();
    assert.ok(connected?.startsWith('40/vt,'), `se esperaba connect, llegó: ${connected}`);

    const [eventPacket] = await client.receive();
    assert.ok(eventPacket !== undefined && eventPacket.startsWith('42/vt,'), `se esperaba un evento, llegó: ${eventPacket}`);
    const [name, payload] = JSON.parse(eventPacket.slice('42/vt,'.length)) as [string, { seq: number; serverTime: string }];
    assert.equal(name, 'vt.tick');
    assert.ok(Number.isInteger(payload.seq) && payload.seq > 0);
    assert.ok(!Number.isNaN(Date.parse(payload.serverTime)));
  });
});
