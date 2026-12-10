// Brigadista simulado para probar el smartphone sin reloj (H4.6).
//
// Hace lo que hará la app del reloj en H5, con las mismas llamadas de la API:
//   1. pide un código de emparejamiento y lo muestra; el administrador lo aprueba
//      en el teléfono (Vincular) y el script recoge su sesión de reloj;
//   2. se pone en servicio y envía una ubicación simulada cada pocos segundos;
//   3. al recibir una misión por Socket.IO, la acepta (o la rechaza) y avanza
//      En camino -> En sitio -> Controlado, moviéndose hacia el incidente;
//   4. espera a que el administrador cierre o cancele, y vuelve a esperar misión.
// Con Ctrl+C cierra la sesión del reloj. Todo es simulado (RNF-09).
//
// Cada vez que llega un evento de misión, o al (re)conectar, el script consulta
// GET /me/mission y actúa según la etapa: un evento repetido o perdido no hace
// que repita ni salte un paso (E7 §5).
//
// Uso:  npm run demo:brigadist
// Variables (en el entorno):
//   DEMO_SERVER_URL         por omisión http://127.0.0.1:3000
//   DEMO_BRIGADIST_MODE     accept (por omisión); reject: rechaza cada misión ("Demasiado lejos");
//                           support: como accept, pero en el sitio pide apoyo y espera a que la
//                           coordinación lo atienda antes de marcar Controlado (H7-G)
//   DEMO_SUPPORT_TYPE       tipo de apoyo del modo support, por omisión MEDICAL
//   DEMO_STEP_DELAY_MS      pausa antes de cada paso del brigadista, por omisión 4000
import { setTimeout as sleep } from 'node:timers/promises';
import type { z } from 'zod';
import { io } from 'socket.io-client';
import { PairingCreated, PairingPending, SessionGrant } from '../../shared/contracts/auth.ts';
import { CommandResult, WatchSnapshot } from '../../shared/contracts/dispatch.ts';
import type { WatchMission } from '../../shared/contracts/dispatch.ts';
import { Catalogs } from '../../shared/contracts/catalogs.ts';
import { Brigadist } from '../../shared/contracts/personnel.ts';
import { SupportRequest } from '../../shared/contracts/support.ts';
import { RealtimeEvents } from '../../shared/contracts/realtime.ts';
import type { RealtimeEventName } from '../../shared/contracts/realtime.ts';

const SERVER = (process.env.DEMO_SERVER_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const API = `${SERVER}/api/v1`;
const MODE = process.env.DEMO_BRIGADIST_MODE ?? 'accept';
const SUPPORT_TYPE = process.env.DEMO_SUPPORT_TYPE ?? 'MEDICAL';
const STEP_DELAY_MS = Number(process.env.DEMO_STEP_DELAY_MS ?? 4000);
/** Cada cuánto se envía la ubicación (el servidor considera "en línea" una ubicación reciente, E1 §5). */
const LOCATION_EVERY_MS = 10_000;
/** El servidor acepta un punto cada 5 s por sesión (H5-E2). */
const LOCATION_MIN_INTERVAL_MS = 5_100;
/** El reloj consulta el emparejamiento cada ~3 s (openapi: /pairing/{id}/claim). */
const CLAIM_EVERY_MS = 3000;
/** Punto de partida ficticio: unos 900 m al noroeste del centro de la zona de la demo (H7-A). */
const START_OFFSET = { latitude: 0.0046, longitude: -0.0073 };

if (MODE !== 'accept' && MODE !== 'reject' && MODE !== 'support') {
  console.error('DEMO_BRIGADIST_MODE debe ser accept, reject o support');
  process.exit(2);
}

class ApiFailure extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

// ── HTTP con validación de contrato ─────────────────────────────────────────

let token: string | undefined;

/**
 * Llama a la API; acepta los estados de `expected` y valida el cuerpo con el
 * esquema de ese estado. `T` es el tipo del cuerpo validado (unión si hay varios).
 */
async function call<T>(
  method: string,
  path: string,
  expected: Record<number, z.ZodType<unknown> | null>,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(API + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new ApiFailure(`${method} ${path}: sin respuesta del servidor (${(error as Error).message})`);
  }
  const text = await response.text();
  if (!(response.status in expected)) {
    throw new ApiFailure(`${method} ${path}: HTTP ${response.status} ${text}`, response.status);
  }
  const schema = expected[response.status];
  if (!schema) return { status: response.status, data: undefined as T };
  const parsed = schema.safeParse(text ? JSON.parse(text) : undefined);
  if (!parsed.success) throw new ApiFailure(`${method} ${path}: la respuesta no cumple el contrato\n${parsed.error.message}`);
  return { status: response.status, data: parsed.data as T };
}

function log(message: string): void {
  console.log(`${new Date().toLocaleTimeString('es-MX', { hour12: false })}  ${message}`);
}

// ── 1. Emparejamiento (ADR-004) ─────────────────────────────────────────────

async function pair(): Promise<string> {
  for (;;) {
    const created = (await call<PairingCreated>('POST', '/pairing', { 201: PairingCreated }, { deviceType: 'WATCH' })).data;
    console.log(`\n  Código de emparejamiento:  ${created.code}`);
    console.log('  Apruébalo en el teléfono: Vincular > Reloj de brigadista > elige el brigadista.\n');
    for (;;) {
      await sleep(CLAIM_EVERY_MS);
      try {
        const claim = await call<SessionGrant | PairingPending>(
          'POST',
          `/pairing/${created.pairingId}/claim`,
          { 200: SessionGrant, 202: PairingPending },
          { pollSecret: created.pollSecret },
        );
        if (claim.status === 200) {
          const grant = claim.data as SessionGrant;
          log(`emparejado: sesión de reloj para ${grant.principal.brigadist?.callSign ?? '(sin brigadista)'}`);
          return grant.token;
        }
      } catch (error) {
        if (error instanceof ApiFailure && (error.status === 410 || error.status === 404)) {
          log('el código venció; se pide otro');
          break;
        }
        throw error;
      }
    }
  }
}

// ── 2. Ubicación simulada ───────────────────────────────────────────────────

let position = { latitude: 0, longitude: 0 };
let lastLocationAt = 0;
let locationQueue: Promise<void> = Promise.resolve();

/** Envía la posición actual respetando el intervalo mínimo; los envíos se encadenan. */
function sendLocation(): Promise<void> {
  locationQueue = locationQueue.catch(() => undefined).then(sendLocationNow);
  return locationQueue;
}

async function sendLocationNow(): Promise<void> {
  const wait = lastLocationAt + LOCATION_MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastLocationAt = Date.now();
  await call('POST', '/me/location', { 204: null }, {
    ...position,
    accuracyM: 8,
    source: 'SIMULATED',
    recordedAt: new Date().toISOString(),
  });
}

/** Avanza `fraction` del camino que falta hasta `target`. */
function moveTowards(target: { latitude: number; longitude: number }, fraction: number): void {
  position = {
    latitude: position.latitude + (target.latitude - position.latitude) * fraction,
    longitude: position.longitude + (target.longitude - position.longitude) * fraction,
  };
}

// ── 3. Misión: actuar según la etapa ────────────────────────────────────────

async function stage(mission: WatchMission, body: Record<string, string>): Promise<void> {
  const result = await call<CommandResult>('POST', `/incidents/${mission.incidentId}/stage`, { 200: CommandResult }, body);
  log(`${mission.folio}: ${body.target} (versión ${result.data.incident.version})`);
}

/** Un paso según la etapa actual. Devuelve false si no hay nada que hacer hasta el próximo evento. */
async function act(mission: WatchMission): Promise<boolean> {
  switch (mission.stage) {
    case 'ASSIGNED':
      if (MODE === 'reject') {
        await stage(mission, { target: 'REJECTED', reason: 'TOO_FAR' });
      } else {
        await stage(mission, { target: 'ACCEPTED' });
      }
      return true;
    case 'ACCEPTED':
      await stage(mission, { target: 'EN_ROUTE' });
      return true;
    case 'EN_ROUTE':
      // Se acerca en tres tramos y llega al punto del incidente.
      for (const fraction of [0.4, 0.6, 1]) {
        moveTowards(mission.location, fraction);
        await sendLocation();
        log(`${mission.folio}: en camino, ubicación ${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}`);
        await sleep(STEP_DELAY_MS / 2);
      }
      await stage(mission, { target: 'ON_SITE' });
      return true;
    case 'ON_SITE':
      if (MODE === 'support') {
        const requests = mission.supportRequests ?? [];
        if (requests.length === 0) {
          const request = await call<SupportRequest>('POST', `/incidents/${mission.incidentId}/support-requests`, { 201: SupportRequest, 200: SupportRequest }, { supportType: SUPPORT_TYPE });
          log(`${mission.folio}: apoyo ${request.data.supportType} solicitado (simulación: no se contacta a nadie)`);
          return true;
        }
        if (requests.some((request) => request.status === 'PENDING')) {
          log(`${mission.folio}: esperando que la coordinación atienda el apoyo`);
          return false;
        }
      }
      await stage(mission, { target: 'CONTROLLED' });
      return true;
    case 'CONTROLLED':
      log(`${mission.folio}: controlado; esperando el cierre del administrador`);
      return false;
    default:
      return false; // REJECTED, CLOSED, CANCELLED: el servidor quitará la misión.
  }
}

let working = false;
let pending = false;

/** Lee la misión y avanza hasta quedar a la espera. Una sola ejecución a la vez. */
async function sync(): Promise<void> {
  if (working) {
    pending = true;
    return;
  }
  working = true;
  try {
    do {
      pending = false;
      for (;;) {
        const snapshot = (await call<WatchSnapshot>('GET', '/me/mission', { 200: WatchSnapshot })).data;
        const mission = snapshot.mission;
        if (!mission) {
          log(`${snapshot.brigadist.callSign} ${snapshot.brigadist.availability}: esperando misión`);
          break;
        }
        if (mission.stage === 'ASSIGNED') log(`${mission.folio}: misión recibida (${mission.typeCode}, ${mission.priorityCode})`);
        await sleep(STEP_DELAY_MS);
        if (!(await act(mission))) break;
      }
    } while (pending);
  } catch (error) {
    // Un 409 significa que el administrador cambió la misión mientras tanto: se vuelve a leer.
    if (error instanceof ApiFailure && error.status === 409) {
      log('la misión cambió mientras tanto; se vuelve a leer');
      pending = true;
    } else {
      log(`error: ${(error as Error).message}`);
    }
  } finally {
    working = false;
  }
  if (pending) void sync();
}

// ── 4. Arranque y salida ────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`Brigadista simulado contra ${SERVER} (modo ${MODE}). Ctrl+C para salir.`);
  token = await pair();
  const catalogs = await call<Catalogs>('GET', '/catalogs', { 200: Catalogs });
  const center = catalogs.data.mapDefaults.center;
  position = { latitude: center.latitude + START_OFFSET.latitude, longitude: center.longitude + START_OFFSET.longitude };
  log('punto de partida: cerca del centro de la zona de la demo del servidor');

  const me = await call<WatchSnapshot>('GET', '/me/mission', { 200: WatchSnapshot });
  if (me.data.brigadist.availability === 'OFF_DUTY') {
    const available = await call<Brigadist>('PUT', '/me/availability', { 200: Brigadist }, { availability: 'AVAILABLE' });
    log(`${available.data.callSign} en servicio`);
  }
  await sendLocation();
  const locationTimer = setInterval(() => {
    sendLocation().catch((error: Error) => log(`ubicación no enviada: ${error.message}`));
  }, LOCATION_EVERY_MS);

  const socket = io(SERVER, { auth: { token, protocol: 1 }, transports: ['websocket'] });
  socket.on('connect', () => {
    log('tiempo real conectado');
    void sync(); // resincronizar en cada conexión (E7 §5)
  });
  socket.on('disconnect', (reason: string) => {
    log(`tiempo real desconectado (${reason})`);
    // El servidor solo corta así al revocar la sesión: se vinculó otro reloj a este
    // brigadista (H5-E1) o se cerró la sesión. Sin sesión no hay nada que hacer.
    if (reason === 'io server disconnect') {
      log('el servidor cerró la sesión de este reloj (¿se vinculó otro reloj al mismo brigadista?)');
      void shutdown(1, false);
    }
  });
  socket.on('connect_error', (error: Error & { data?: { code?: string } }) => {
    log(`sin conexión de tiempo real (${error.data?.code ?? error.message})`);
    if (error.data?.code === 'UNAUTHENTICATED') void shutdown(1, false);
  });
  socket.onAny((event: string, payload: unknown) => {
    const schema = RealtimeEvents[event as RealtimeEventName];
    if (!schema?.safeParse(payload).success) {
      log(`evento que no cumple el contrato: ${event}`);
      return;
    }
    if (event === 'mission.ended') {
      const ended = payload as { folio: string; reason: string };
      const text = { CLOSED: 'cerrada', CANCELLED: 'cancelada', REJECTED: 'rechazada' }[ended.reason] ?? ended.reason;
      log(`${ended.folio}: misión ${text}`);
    }
    // El modo support espera a que atiendan su solicitud: support.resolved también despierta.
    if (event.startsWith('mission.') || event === 'support.resolved') void sync();
  });

  let stopping = false;
  /** Termina; con `logout`, cierra antes la sesión del reloj en el servidor. */
  async function shutdown(code: number, logout = true): Promise<void> {
    if (stopping) return;
    stopping = true;
    clearInterval(locationTimer);
    socket.close();
    if (!logout) process.exit(code);
    try {
      await call('POST', '/auth/logout', { 204: null });
      log('sesión del reloj cerrada');
    } catch (error) {
      log(`no se pudo cerrar la sesión: ${(error as Error).message}`);
    }
    process.exit(code);
  }
  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
}

main().catch((error: Error) => {
  console.error(`\nFALLO: ${error.message}`);
  process.exit(1);
});
