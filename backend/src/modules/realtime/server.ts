// Servidor Socket.IO (ADR-002, docs/07-eventos-socketio.md).
// Solo emite del servidor al cliente: no se registran manejadores de eventos del cliente (E7 §8).
// Las salas las asigna solo el servidor a partir de la sesión (E7 §2, S-06, RNF-08).
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { Namespace, Socket } from 'socket.io';
import type { Principal } from '../../../../shared/contracts/auth.ts';
import type { DomainBus } from '../../platform/bus.ts';
import { brigadistRoom, ROOM_ADMINS, ROOM_DISPLAYS, routeFact, sessionRoom } from './fact-router.ts';

/** Versión del protocolo de eventos que entiende este servidor (E7 §1.1, S-05). */
export const SUPPORTED_PROTOCOL = 1;

/** Códigos de rechazo del handshake, enviados en `connect_error` como `data.code` (E7 §1.1). */
export type HandshakeErrorCode = 'UNAUTHENTICATED' | 'UNSUPPORTED_PROTOCOL';

/** Intervalo del evento de prueba `vt.tick` (VT-02). */
const VT_TICK_INTERVAL_MS = 2_000;

export interface RealtimeOptions {
  readonly verificationsEnabled: boolean;
  /** Valida el token del handshake: el mismo que en REST (ADR-004). */
  readonly authenticate: (token: string) => Promise<Principal | undefined>;
  /** Hechos de dominio, publicados después de cada COMMIT (RT-04). */
  readonly bus: DomainBus;
}

export function createRealtime(httpServer: HttpServer, options: RealtimeOptions): Server {
  // Mismo origen que la API: sin CORS (ADR-009). Ruta y transportes por defecto (E7 §1).
  const io = new Server(httpServer);

  // Espacio de nombres principal "/": solo sesiones válidas (E7 §1.1).
  const main = io.of('/');
  main.use((socket, next) => {
    const protocolError = checkProtocol(socket);
    if (protocolError) return next(protocolError);
    const token = handshakeToken(socket);
    if (!token) return next(handshakeError('UNAUTHENTICATED', 'Sesión inválida o ausente'));
    options.authenticate(token).then(
      (principal) => {
        if (!principal) return next(handshakeError('UNAUTHENTICATED', 'Sesión inválida o ausente'));
        socket.data.principal = principal;
        next();
      },
      (error: unknown) => {
        // Sin detalles internos hacia el cliente; el error completo queda en el log.
        console.error('Socket.IO: error al validar la sesión:', error);
        next(new Error('Error interno del servidor'));
      },
    );
  });

  main.on('connection', (socket) => {
    for (const room of roomsFor(socket.data.principal as Principal)) void socket.join(room);
  });

  // Hechos → eventos por sala (E7 §3). Logout → desconectar los sockets de la sesión (E7 §1.2).
  const unsubscribe = options.bus.subscribe((fact) => {
    if (fact.type === 'SessionRevoked') {
      main.in(sessionRoom(fact.sessionId)).disconnectSockets(true);
      return;
    }
    for (const emission of routeFact(fact, new Date().toISOString())) {
      main.to(emission.room).emit(emission.event, emission.payload);
    }
  });
  httpServer.once('close', unsubscribe);

  if (options.verificationsEnabled) {
    registerVerificationNamespace(io.of('/vt'));
  }

  return io;
}

/**
 * Espacio de nombres /vt (VT-02): emite `vt.tick` cada 2 s a todos los conectados.
 * Sirve para comprobar recepción y reconexión desde Kotlin. Solo existe con
 * RESCUENET_VERIFICATIONS=true y no forma parte del contrato de E7.
 */
function registerVerificationNamespace(namespace: Namespace): void {
  namespace.use((socket, next) => next(checkProtocol(socket)));

  let seq = 0;
  const timer = setInterval(() => {
    seq += 1;
    namespace.emit('vt.tick', { seq, serverTime: new Date().toISOString() });
  }, VT_TICK_INTERVAL_MS);
  // No mantiene vivo el proceso por sí solo (cierre ordenado, pruebas).
  timer.unref();

  namespace.on('connection', (socket) => {
    console.log(`[vt] conectado ${socket.id} (${socket.conn.transport.name})`);
    socket.conn.once('upgrade', () => console.log(`[vt] ${socket.id} subió a websocket`));
    socket.on('disconnect', (reason) => console.log(`[vt] desconectado ${socket.id}: ${reason}`));
  });
}

/** Salas de una sesión (E7 §2). */
export function roomsFor(principal: Principal): string[] {
  const rooms = [sessionRoom(principal.sessionId)];
  if (principal.role === 'ADMIN') rooms.push(ROOM_ADMINS);
  if (principal.role === 'DISPLAY') rooms.push(ROOM_DISPLAYS);
  if (principal.role === 'BRIGADIST' && principal.brigadist) rooms.push(brigadistRoom(principal.brigadist.id));
  return rooms;
}

function handshakeToken(socket: Socket): string | undefined {
  const auth: unknown = socket.handshake.auth;
  const token = typeof auth === 'object' && auth !== null ? (auth as Record<string, unknown>).token : undefined;
  return typeof token === 'string' && token.length > 0 ? token : undefined;
}

function checkProtocol(socket: Socket): Error | undefined {
  const auth: unknown = socket.handshake.auth;
  const protocol = typeof auth === 'object' && auth !== null ? (auth as Record<string, unknown>).protocol : undefined;
  // El cliente Java/Kotlin 2.x solo envía textos en `auth` (Map<String, String>),
  // así que se acepta 1 o "1" (hallazgo de VT-02). Cualquier otro valor se rechaza.
  if (protocol !== SUPPORTED_PROTOCOL && protocol !== String(SUPPORTED_PROTOCOL)) {
    return handshakeError('UNSUPPORTED_PROTOCOL', `Protocolo no soportado; se espera ${SUPPORTED_PROTOCOL}`);
  }
  return undefined;
}

function handshakeError(code: HandshakeErrorCode, message: string): Error {
  // Socket.IO envía `data` al cliente junto con el mensaje en `connect_error`.
  return Object.assign(new Error(message), { data: { code } });
}
