// Salas, privacidad y desconexión con clientes Socket.IO reales (E7 §1.2 y §2).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server } from 'socket.io';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import { DomainBus } from '../../platform/bus.ts';
import { createRealtime, roomsFor } from './server.ts';
import { TestSocket } from '../../../tests/helpers/socket-client.ts';
import { BRIGADIST_ID, OTHER_BRIGADIST_ID, brigadist, incident, mission } from '../../../tests/helpers/realtime-samples.ts';

const session = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Sesiones conocidas por token (el handshake real ya se prueba en server.test.ts y en auth). */
const PRINCIPALS: Record<string, Principal> = {
  admin: { sessionId: session(1), role: 'ADMIN', deviceType: 'PHONE', user: { id: session(11), displayName: 'Coordinación' } },
  tv: { sessionId: session(2), role: 'DISPLAY', deviceType: 'TV' },
  watch: {
    sessionId: session(3),
    role: 'BRIGADIST',
    deviceType: 'WATCH',
    user: { id: BRIGADIST_ID, displayName: 'Brigadista Ficticio' },
    brigadist: { id: BRIGADIST_ID, callSign: 'B-07', displayName: 'Brigadista Ficticio' },
  },
  otherWatch: {
    sessionId: session(4),
    role: 'BRIGADIST',
    deviceType: 'WATCH',
    user: { id: OTHER_BRIGADIST_ID, displayName: 'Otro' },
    brigadist: { id: OTHER_BRIGADIST_ID, callSign: 'B-08', displayName: 'Otro' },
  },
};

describe('realtime: salas y entrega (Socket.IO real)', () => {
  const bus = new DomainBus();
  const httpServer = createServer();
  let io: Server;
  let url: string;
  const sockets: Record<string, TestSocket> = {};

  before(async () => {
    io = createRealtime(httpServer, { verificationsEnabled: false, bus, authenticate: async (token) => PRINCIPALS[token] });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    for (const token of Object.keys(PRINCIPALS)) {
      sockets[token] = new TestSocket(url, { token, protocol: 1 });
      await sockets[token].connected();
    }
  });
  after(async () => {
    for (const socket of Object.values(sockets)) socket.close();
    await io.close();
  });

  it('cada rol queda en sus salas', () => {
    assert.deepEqual(roomsFor(PRINCIPALS.admin!), [`session:${session(1)}`, 'admins']);
    assert.deepEqual(roomsFor(PRINCIPALS.tv!), [`session:${session(2)}`, 'displays']);
    assert.deepEqual(roomsFor(PRINCIPALS.watch!), [`session:${session(3)}`, `brigadist:${BRIGADIST_ID}`]);
  });

  it('un hecho llega a las salas correctas y a ninguna otra', async () => {
    bus.publish({ type: 'AssignmentCreated', incident, mission: { brigadistId: BRIGADIST_ID, mission } });
    const [admin, tv, watch] = await Promise.all([
      sockets.admin!.waitFor('incident.changed', (p) => p.change === 'ASSIGNED'),
      sockets.tv!.waitFor('incident.changed', (p) => p.change === 'ASSIGNED'),
      sockets.watch!.waitFor('mission.assigned'),
    ]);
    assert.equal(admin.payload.incident.assignedBrigadist.displayName, 'Brigadista Ficticio');
    assert.equal(tv.payload.incident.assignedBrigadist.displayName, undefined);
    assert.equal(watch.payload.mission.folio, 'INC-000123');

    // Un evento posterior sirve de marca: lo que no llegó antes de él ya no llegará.
    bus.publish({ type: 'AvailabilityChanged', brigadist });
    await Promise.all([sockets.admin!.waitFor('brigadist.changed'), sockets.tv!.waitFor('brigadist.changed')]);
    assert.ok(!sockets.watch!.events.some((e) => e.event === 'incident.changed' || e.event === 'brigadist.changed'));
    assert.ok(!sockets.otherWatch!.events.some((e) => e.event.startsWith('mission.')), 'otro reloj no ve misiones ajenas');
    assert.ok(!sockets.admin!.events.some((e) => e.event.startsWith('mission.')));
    assert.ok(!sockets.tv!.events.some((e) => JSON.stringify(e.payload).includes('displayName')), 'la TV nunca recibe nombres');
  });

  it('el cliente no puede unirse a otras salas ni emitir acciones (E7 §8)', async () => {
    sockets.otherWatch!.socket.emit('join', `brigadist:${BRIGADIST_ID}`);
    sockets.otherWatch!.socket.emit('stage', { target: 'ACCEPTED' });
    bus.publish({ type: 'IncidentStageChanged', change: 'STAGE_CHANGED', incident, mission: { brigadistId: BRIGADIST_ID, mission } });
    await sockets.watch!.waitFor('mission.changed');
    await sockets.admin!.waitFor('incident.changed', (p) => p.change === 'STAGE_CHANGED');
    assert.ok(!sockets.otherWatch!.events.some((e) => e.event === 'mission.changed'));
  });

  it('logout: desconecta solo los sockets de esa sesión, sin reconexión automática', async () => {
    const second = new TestSocket(url, { token: 'tv', protocol: 1 });
    await second.connected();
    const reasons = Promise.all([sockets.tv!.disconnected(), second.disconnected()]);
    bus.publish({ type: 'SessionRevoked', sessionId: session(2) });
    // "io server disconnect": Socket.IO no reconecta solo y el cliente vuelve a la pantalla de acceso.
    assert.deepEqual(await reasons, ['io server disconnect', 'io server disconnect']);
    assert.ok(sockets.admin!.socket.connected);
    assert.ok(sockets.watch!.socket.connected);
  });
});
