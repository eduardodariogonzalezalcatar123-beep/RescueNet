// Demo completa de E6 §6 por HTTP, sin ninguna app (salidas de H2 y H3).
//
// Recorre la preparación (emparejar reloj y TV) y los pasos D1…D5, y valida cada
// respuesta con los mismos esquemas Zod de shared/contracts. Además conecta por
// Socket.IO como administrador, TV y reloj, y comprueba que cada paso produce sus
// eventos en vivo, a las salas correctas y en menos de 2 s (E7, RNF-01). Termina
// con código 1 en el primer fallo. Todo es simulado (RNF-09): datos ficticios, sin servicios reales.
//
// Uso:  npm run demo:http
// Variables (en infrastructure/docker/.env o en el entorno):
//   SEED_DEMO_PASSWORD   contraseña del administrador de las semillas (obligatoria)
//   DEMO_SERVER_URL      por omisión http://127.0.0.1:3000
//   DEMO_CALL_SIGN       brigadista que recibe la misión, por omisión B-01
//   DEMO_STEP_DELAY_MS   pausa entre pasos, para seguir la demo en pantalla (por omisión 0)
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { z } from 'zod';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { HealthResponse } from '../../shared/contracts/health.ts';
import { PairingApproved, PairingCreated, PairingPending, Principal, SessionGrant } from '../../shared/contracts/auth.ts';
import { Catalogs } from '../../shared/contracts/catalogs.ts';
import { CommandResult, WatchSnapshot } from '../../shared/contracts/dispatch.ts';
import { IncidentDetail, IncidentEventList, OperationsSnapshot } from '../../shared/contracts/incidents.ts';
import { Brigadist, BrigadistList } from '../../shared/contracts/personnel.ts';
import { TrackList } from '../../shared/contracts/tracking.ts';
import { RealtimeEvents } from '../../shared/contracts/realtime.ts';
import type { RealtimeEventName } from '../../shared/contracts/realtime.ts';

const SERVER = (process.env.DEMO_SERVER_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const API = `${SERVER}/api/v1`;
const CALL_SIGN = process.env.DEMO_CALL_SIGN ?? 'B-01';
const STEP_DELAY_MS = Number(process.env.DEMO_STEP_DELAY_MS ?? 0);
const ADMIN_PASSWORD = process.env.SEED_DEMO_PASSWORD;

/**
 * Incidente ficticio en el centro de la zona de la demo (H7-A, `mapDefaults` de /catalogs) y
 * recorrido simulado hacia él desde unos 900 m al noroeste. Se fijan al leer los catálogos.
 */
const ROUTE_OFFSETS = [
  { latitude: 0.0046, longitude: -0.0073 },
  { latitude: 0.0029, longitude: -0.0046 },
  { latitude: 0.0014, longitude: -0.0022 },
  { latitude: 0.0002, longitude: -0.0003 },
];
let INCIDENT_LOCATION = { latitude: 0, longitude: 0, reference: 'Simulación: frente a la puerta principal' };
let ROUTE: { latitude: number; longitude: number }[] = [];

/** RNF-01: menos de 2 s de punta a punta en red local. */
const MAX_LATENCY_MS = 2000;
/** Plazo para que llegue un evento esperado. */
const EVENT_TIMEOUT_MS = 5000;

class DemoFailure extends Error {}

// ── Oyente de Socket.IO (E7) ────────────────────────────────────────────────

interface Received {
  event: string;
  payload: any; // ya validado con RealtimeEvents
  latencyMs: number;
}

/** Un cliente conectado con la sesión de un rol que registra y valida cada evento. */
class Listener {
  readonly events: Received[] = [];
  private readonly socket: Socket;
  private readonly label: string;
  private waiters: { match: (e: Received) => boolean; resolve: (e: Received) => void }[] = [];
  disconnectReason: string | undefined;

  private constructor(label: string, token: string) {
    this.label = label;
    this.socket = io(SERVER, { auth: { token, protocol: 1 }, transports: ['websocket'], reconnection: false });
    this.socket.onAny((event: string, payload: { serverTime: string }) => {
      const schema = RealtimeEvents[event as RealtimeEventName];
      if (!schema) throw new DemoFailure(`${label}: evento desconocido ${event}`);
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        console.error(`\nFALLO: ${label}: ${event} no cumple el contrato\n${parsed.error.message}`);
        process.exit(1);
      }
      const received = { event, payload, latencyMs: Date.now() - Date.parse(payload.serverTime) };
      this.events.push(received);
      this.waiters = this.waiters.filter((waiter) => {
        if (!waiter.match(received)) return true;
        waiter.resolve(received);
        return false;
      });
    });
    this.socket.on('disconnect', (reason: string) => {
      this.disconnectReason = reason;
    });
  }

  static async connect(label: string, token: string): Promise<Listener> {
    const listener = new Listener(label, token);
    await new Promise<void>((resolve, reject) => {
      listener.socket.once('connect', () => resolve());
      listener.socket.once('connect_error', (error: Error & { data?: { code?: string } }) =>
        reject(new DemoFailure(`${label}: no se pudo conectar por Socket.IO (${error.data?.code ?? error.message})`)),
      );
    });
    return listener;
  }

  /** Espera el primer evento (ya recibido o futuro) que cumpla `match`. */
  expect(event: RealtimeEventName, match: (payload: any) => boolean, what: string): Promise<Received> {
    const predicate = (e: Received) => e.event === event && match(e.payload);
    const already = this.events.find(predicate);
    if (already) return Promise.resolve(already);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new DemoFailure(`${this.label}: no llegó ${event} (${what}) en ${EVENT_TIMEOUT_MS} ms`)),
        EVENT_TIMEOUT_MS,
      );
      this.waiters.push({
        match: predicate,
        resolve: (e) => {
          clearTimeout(timer);
          resolve(e);
        },
      });
    });
  }

  close(): void {
    this.socket.close();
  }
}

/** Espera el mismo hecho en varios oyentes e informa la peor latencia. */
async function expectLive(
  listeners: Listener[],
  event: RealtimeEventName,
  match: (payload: any) => boolean,
  what: string,
): Promise<Received[]> {
  const received = await Promise.all(listeners.map((listener) => listener.expect(event, match, what)));
  ok(`en vivo: ${event} ${what} -> ${listeners.length} cliente(s), ${Math.max(...received.map((r) => r.latencyMs))} ms`);
  return received;
}

// ── Cliente HTTP con validación de contrato ─────────────────────────────────

interface CallOptions {
  token?: string;
  body?: unknown;
}

async function call<T>(
  method: string,
  path: string,
  expectedStatus: number,
  schema: z.ZodType<T> | undefined,
  options: CallOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(API + path, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new DemoFailure(`${method} ${path}: sin respuesta del servidor (${(error as Error).message})`);
  }
  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : undefined;
  if (response.status !== expectedStatus) {
    throw new DemoFailure(`${method} ${path}: se esperaba ${expectedStatus} y llegó ${response.status}\n${text}`);
  }
  if (!schema) return undefined as T;
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new DemoFailure(`${method} ${path}: la respuesta no cumple el contrato\n${parsed.error.message}`);
  }
  return parsed.data;
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new DemoFailure(message);
}

/**
 * El servidor acepta un punto cada 5 s por sesión (H5-E2): se espera lo que falte
 * desde el anterior. Alarga la demo unos 15 s.
 */
const LOCATION_MIN_INTERVAL_MS = 5_100;
let lastLocationAt = 0;

async function sendLocation(token: string, point: { latitude: number; longitude: number }, accuracyM: number): Promise<void> {
  const wait = lastLocationAt + LOCATION_MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  await call('POST', '/me/location', 204, undefined, {
    token,
    body: { ...point, accuracyM, source: 'SIMULATED', recordedAt: new Date().toISOString() },
  });
  lastLocationAt = Date.now();
}

// ── Salida ──────────────────────────────────────────────────────────────────

let stepNumber = 0;

async function step(title: string): Promise<void> {
  if (stepNumber > 0 && STEP_DELAY_MS > 0) await sleep(STEP_DELAY_MS);
  stepNumber += 1;
  console.log(`\n[${String(stepNumber).padStart(2, '0')}] ${title}`);
}

function ok(message: string): void {
  console.log(`     ok  ${message}`);
}

// ── Emparejamiento por código (ADR-004) ─────────────────────────────────────

async function pairDevice(
  deviceType: 'WATCH' | 'TV',
  adminToken: string,
  brigadistId?: string,
): Promise<{ token: string; principal: Principal }> {
  const created = await call('POST', '/pairing', 201, PairingCreated, { body: { deviceType } });
  ok(`el dispositivo muestra el código ${created.code}`);
  await call('POST', `/pairing/${created.pairingId}/claim`, 202, PairingPending, { body: { pollSecret: created.pollSecret } });
  ok('consulta: pendiente de aprobación');
  const approved = await call('POST', '/pairing/approve', 200, PairingApproved, {
    token: adminToken,
    body: brigadistId ? { code: created.code, brigadistId } : { code: created.code },
  });
  ok(`el smartphone aprueba el código${approved.brigadist ? ` para ${approved.brigadist.callSign}` : ''}`);
  const grant = await call('POST', `/pairing/${created.pairingId}/claim`, 200, SessionGrant, {
    body: { pollSecret: created.pollSecret },
  });
  ok(`sesión ${grant.principal.role} en ${grant.principal.deviceType}`);
  return grant;
}

function seconds(value: number | null): string {
  return value === null ? '-' : `${value} s`;
}

// ── Demo ────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log('RescueNet: demo de E6 §6 por HTTP (simulación académica)');
  console.log(`Servidor: ${SERVER}`);
  if (!ADMIN_PASSWORD) {
    throw new DemoFailure('Falta SEED_DEMO_PASSWORD (infrastructure/docker/.env). ¿Se ejecutaron las semillas (npm run db:seed)?');
  }

  await step('Servidor disponible');
  const health = await call('GET', '/health', 200, HealthResponse);
  ok(`estado ${health.status}, hora del servidor ${health.serverTime}`);

  await step('Preparación · Smartphone: inicio de sesión del administrador');
  const admin = await call('POST', '/auth/login', 200, SessionGrant, { body: { username: 'admin', password: ADMIN_PASSWORD } });
  ok(`sesión de ${admin.principal.user?.displayName}`);
  const adminLive = await Listener.connect('smartphone', admin.token);
  ok('smartphone conectado por Socket.IO (sala admins)');
  const catalogs = await call('GET', '/catalogs', 200, Catalogs, { token: admin.token });
  const type = catalogs.incidentTypes.find((t) => t.code === 'FIRE') ?? catalogs.incidentTypes[0];
  check(type, 'El catálogo de tipos de incidente está vacío');
  ok(`${catalogs.incidentTypes.length} tipos, ${catalogs.priorityLevels.length} prioridades, ${catalogs.stages.length} etapas`);
  const center = catalogs.mapDefaults.center;
  INCIDENT_LOCATION = { ...INCIDENT_LOCATION, ...center };
  ROUTE = ROUTE_OFFSETS.map((offset) => ({ latitude: center.latitude + offset.latitude, longitude: center.longitude + offset.longitude }));
  ok('incidente y recorrido en la zona de la demo del servidor');

  const all = await call('GET', '/brigadists', 200, BrigadistList, { token: admin.token });
  const brigadist = all.items.find((b) => b.callSign === CALL_SIGN);
  check(brigadist, `No existe el brigadista ${CALL_SIGN}. ¿Se ejecutaron las semillas (npm run db:seed)?`);
  check(
    brigadist.availability !== 'ON_MISSION',
    `${CALL_SIGN} ya tiene una misión activa (${brigadist.activeIncidentId}). Ciérrala o usa DEMO_CALL_SIGN con otro brigadista.`,
  );

  let watch: { token: string } | undefined;
  let tv: { token: string } | undefined;
  let watchLive: Listener | undefined;
  let tvLive: Listener | undefined;
  try {
    await step(`Preparación · Reloj: emparejamiento de ${CALL_SIGN}`);
    watch = await pairDevice('WATCH', admin.token, brigadist.id);
    watchLive = await Listener.connect('reloj', watch.token);
    ok(`reloj conectado por Socket.IO (sala brigadist:${CALL_SIGN})`);
    const before = await call('GET', '/me/mission', 200, WatchSnapshot, { token: watch.token });
    check(before.mission === null, 'El reloj no debería tener misión antes de D1');
    ok('foto inicial del reloj: sin misión');
    const available = await call('PUT', '/me/availability', 200, Brigadist, { token: watch.token, body: { availability: 'AVAILABLE' } });
    ok(`${available.callSign} en servicio: ${available.availability}`);
    await sendLocation(watch.token, ROUTE[0]!, 10);
    ok('primera ubicación simulada enviada');
    await expectLive([adminLive], 'brigadist.location', (p) => p.brigadistId === brigadist.id, `de ${CALL_SIGN}`);

    await step('Preparación · TV: emparejamiento y foto inicial');
    tv = await pairDevice('TV', admin.token);
    tvLive = await Listener.connect('TV', tv.token);
    ok('TV conectada por Socket.IO (sala displays)');
    const tvRaw = await fetch(`${API}/snapshot/operations`, { headers: { authorization: `Bearer ${tv.token}` } });
    const tvText = await tvRaw.text();
    const tvSnapshot = OperationsSnapshot.parse(JSON.parse(tvText));
    check(!tvText.includes('displayName'), 'La TV no debe recibir displayName de brigadistas (R-05)');
    ok(`${tvSnapshot.incidents.length} incidentes activos, ${tvSnapshot.brigadists.length} brigadistas, sin nombres (R-05)`);

    await step('D1 · Smartphone: registrar el incidente');
    const incidentRequest = {
      id: randomUUID(),
      typeCode: type.code,
      priorityCode: 'HIGH',
      description: 'Simulación: humo visible en el segundo piso de un edificio de oficinas',
      location: INCIDENT_LOCATION,
    };
    const incident = await call('POST', '/incidents', 201, IncidentDetail, { token: admin.token, body: incidentRequest });
    ok(`${incident.folio} registrado: ${type.label}, prioridad ${incident.priorityCode}`);
    await expectLive([adminLive, tvLive], 'incident.registered', (p) => p.incident.id === incident.id, incident.folio);
    const retry = await call('POST', '/incidents', 200, IncidentDetail, { token: admin.token, body: incidentRequest });
    check(retry.folio === incident.folio, 'El reintento creó un incidente distinto');
    ok('reintento con el mismo id: 200, sin duplicar (D-01)');

    await step('D2 · Smartphone: brigadistas cercanos y asignación');
    const near = await call(
      'GET',
      `/brigadists?availability=AVAILABLE&nearLat=${INCIDENT_LOCATION.latitude}&nearLon=${INCIDENT_LOCATION.longitude}`,
      200,
      BrigadistList,
      { token: admin.token },
    );
    const candidate = near.items.find((b) => b.id === brigadist.id);
    check(candidate, `${CALL_SIGN} no aparece como disponible`);
    ok(`${near.items.map((b) => `${b.callSign} ${b.distanceMeters ?? '?'} m`).join(', ')}`);
    const assigned = await call('POST', `/incidents/${incident.id}/assignment`, 200, CommandResult, {
      token: admin.token,
      body: { brigadistId: brigadist.id },
    });
    check(assigned.changed && assigned.incident.stage === 'ASSIGNED', 'La asignación no cambió la etapa a ASSIGNED');
    ok(`${incident.folio} asignado a ${CALL_SIGN} (versión ${assigned.incident.version})`);
    await expectLive([adminLive, tvLive], 'incident.changed', (p) => p.incident.id === incident.id && p.change === 'ASSIGNED', 'ASSIGNED');
    await expectLive([adminLive, tvLive], 'brigadist.changed', (p) => p.brigadist.id === brigadist.id && p.brigadist.availability === 'ON_MISSION', `${CALL_SIGN} en misión`);

    await step('D3 · Reloj: recibe la misión y la acepta');
    const [assignedLive] = await expectLive([watchLive], 'mission.assigned', (p) => p.mission.incidentId === incident.id, 'el reloj vibra (CU-10)');
    ok(`misión ${assignedLive!.payload.mission.folio} recibida por evento, etapa ${assignedLive!.payload.mission.stage}`);
    const mission = await call('GET', '/me/mission', 200, WatchSnapshot, { token: watch.token });
    check(mission.mission?.incidentId === incident.id, 'El reloj no ve la misión asignada');
    ok('la foto inicial del reloj coincide con el evento');
    const accepted = await call('POST', `/incidents/${incident.id}/stage`, 200, CommandResult, {
      token: watch.token,
      body: { target: 'ACCEPTED' },
    });
    ok(`aceptada (versión ${accepted.incident.version})`);
    await expectLive([adminLive, tvLive], 'incident.changed', (p) => p.incident.id === incident.id && p.change === 'ACCEPTED', 'ACCEPTED');
    await expectLive([watchLive], 'mission.changed', (p) => p.mission.incidentId === incident.id && p.change === 'ACCEPTED', 'ACCEPTED');
    const acceptedAgain = await call('POST', `/incidents/${incident.id}/stage`, 200, CommandResult, {
      token: watch.token,
      body: { target: 'ACCEPTED' },
    });
    check(!acceptedAgain.changed, 'Repetir ACCEPTED no debería cambiar nada');
    ok('reintento de aceptar: changed false (ADR-010)');

    await step('D4 · Reloj: en camino, en sitio y controlado, con ubicación en paralelo');
    for (const [index, target] of (['EN_ROUTE', 'ON_SITE', 'CONTROLLED'] as const).entries()) {
      const point = ROUTE[Math.min(index + 1, ROUTE.length - 1)]!;
      await sendLocation(watch.token, point, 8);
      const result = await call('POST', `/incidents/${incident.id}/stage`, 200, CommandResult, { token: watch.token, body: { target } });
      ok(`${target} (versión ${result.incident.version}); ubicación ${point.latitude}, ${point.longitude}`);
      const version = result.incident.version;
      await expectLive([adminLive, tvLive], 'incident.changed', (p) => p.incident.id === incident.id && p.incident.version === version, target);
      await expectLive([watchLive], 'mission.changed', (p) => p.mission.incidentId === incident.id && p.mission.version === version, target);
      if (STEP_DELAY_MS > 0) await sleep(STEP_DELAY_MS);
    }

    await step('D5 · Smartphone: cierre, historial y tiempos');
    const closed = await call('POST', `/incidents/${incident.id}/stage`, 200, CommandResult, {
      token: admin.token,
      body: { target: 'CLOSED', note: 'Simulación: sin lesionados; se ventiló el área' },
    });
    check(closed.incident.stage === 'CLOSED', 'El incidente no quedó cerrado');
    ok(`${incident.folio} cerrado (versión ${closed.incident.version})`);
    await expectLive([adminLive, tvLive], 'incident.changed', (p) => p.incident.id === incident.id && p.change === 'CLOSED', 'CLOSED');
    await expectLive([watchLive], 'mission.ended', (p) => p.incidentId === incident.id && p.reason === 'CLOSED', 'CLOSED');
    await expectLive([adminLive, tvLive], 'brigadist.changed', (p) => p.brigadist.id === brigadist.id && p.brigadist.availability === 'AVAILABLE', `${CALL_SIGN} disponible`);
    const detail = await call('GET', `/incidents/${incident.id}`, 200, IncidentDetail, { token: admin.token });
    const t = detail.timings;
    ok(
      `tiempos: asignación ${seconds(t.assignmentSeconds)}, respuesta ${seconds(t.responseSeconds)}, ` +
        `traslado ${seconds(t.travelSeconds)}, en sitio ${seconds(t.onSiteSeconds)}, total ${seconds(t.totalSeconds)}`,
    );
    check(t.totalSeconds !== null, 'Falta el tiempo total de un incidente cerrado');
    const events = await call('GET', `/incidents/${incident.id}/events`, 200, IncidentEventList, { token: admin.token });
    const expected = ['INCIDENT_REGISTERED', 'ASSIGNED', 'ACCEPTED', 'STAGE_CHANGED', 'STAGE_CHANGED', 'STAGE_CHANGED', 'CLOSED'];
    check(
      JSON.stringify(events.items.map((e) => e.eventType)) === JSON.stringify(expected),
      `Bitácora inesperada: ${events.items.map((e) => e.eventType).join(', ')}`,
    );
    for (const event of events.items) {
      const stages = event.toStage ? ` ${event.fromStage} -> ${event.toStage}` : '';
      ok(`bitácora #${event.id} v${event.incidentVersion} ${event.eventType}${stages} por ${event.actor.role}/${event.actor.deviceType}`);
    }
    const track = await call('GET', `/incidents/${incident.id}/track`, 200, TrackList, { token: admin.token });
    ok(`recorrido guardado durante la misión: ${track.items.length} puntos`);

    await step('Cierre de la demo · TV y reloj');
    const finalSnapshot = await call('GET', '/snapshot/operations', 200, OperationsSnapshot, { token: tv.token });
    check(!finalSnapshot.incidents.some((i) => i.id === incident.id), 'Un incidente cerrado no debe aparecer como activo');
    const released = finalSnapshot.brigadists.find((b) => b.id === brigadist.id);
    check(released?.availability === 'AVAILABLE', `${CALL_SIGN} debería quedar disponible tras el cierre`);
    ok(`la TV ya no muestra ${incident.folio}; ${CALL_SIGN} queda ${released.availability}`);
    const after = await call('GET', '/me/mission', 200, WatchSnapshot, { token: watch.token });
    check(after.mission === null, 'El reloj no debería tener misión tras el cierre');
    ok('el reloj queda sin misión');

    await step('Tiempo real · lo que cada sala recibió (E7)');
    const ofIncident = (events: Received[]) =>
      events.filter((e) => e.event.startsWith('incident.') && e.payload.incident.id === incident.id);
    const versions = ofIncident(adminLive.events).map((e) => e.payload.incident.version);
    check(
      JSON.stringify(versions) === JSON.stringify([1, 2, 3, 4, 5, 6, 7]),
      `Versiones del incidente en vivo: ${versions.join(', ')} (se esperaban 1…7, sin duplicados por los reintentos)`,
    );
    ok(`smartphone: ${ofIncident(adminLive.events).length} cambios de ${incident.folio}, versiones ${versions.join(', ')}; los reintentos no emitieron nada`);
    check(
      !tvLive.events.some((e) => JSON.stringify(e.payload).includes('displayName')),
      'La TV recibió un displayName por Socket.IO (R-05)',
    );
    ok(`TV: ${tvLive.events.length} eventos, ninguno con nombres de brigadistas (R-05)`);
    check(
      watchLive.events.every((e) => e.event.startsWith('mission.')),
      `El reloj recibió eventos que no son de su misión: ${[...new Set(watchLive.events.map((e) => e.event))].join(', ')}`,
    );
    check(!adminLive.events.concat(tvLive.events).some((e) => e.event.startsWith('mission.')), 'Un evento mission.* llegó fuera del reloj');
    ok(`reloj: ${watchLive.events.length} eventos, todos de su misión`);
    const all = [...adminLive.events, ...tvLive.events, ...watchLive.events];
    const worst = Math.max(...all.map((e) => e.latencyMs));
    check(worst < MAX_LATENCY_MS, `Un evento tardó ${worst} ms (RNF-01: menos de ${MAX_LATENCY_MS} ms)`);
    ok(`${all.length} eventos en total; latencia máxima ${worst} ms (RNF-01: menos de ${MAX_LATENCY_MS} ms)`);
  } finally {
    // Las sesiones de la demo no se quedan abiertas; el logout desconecta sus sockets (E7 §1.2).
    for (const session of [watch, tv]) {
      if (session) await call('POST', '/auth/logout', 204, undefined, { token: session.token }).catch(() => undefined);
    }
    await call('POST', '/auth/logout', 204, undefined, { token: admin.token }).catch(() => undefined);
    await sleep(200);
    for (const listener of [adminLive, tvLive, watchLive]) listener?.close();
  }
  const reasons = [adminLive, tvLive, watchLive].map((l) => l?.disconnectReason);
  check(
    reasons.every((reason) => reason === 'io server disconnect'),
    `Tras el logout, el servidor debía cerrar los sockets; motivos: ${reasons.join(', ')}`,
  );
  ok('logout del smartphone, la TV y el reloj: el servidor cerró sus sockets (E7 §1.2)');

  console.log('\nDemo completa: todos los pasos de E6 §6 cumplen el contrato, y sus eventos de E7 llegaron en vivo.');
}

main().catch((error: unknown) => {
  if (error instanceof DemoFailure) {
    console.error(`\nFALLO: ${error.message}`);
  } else {
    console.error('\nError inesperado:', error);
  }
  process.exitCode = 1;
});
