// Genera shared/fixtures/*.json con respuestas y eventos REALES del servidor (R-06, H4-D).
//
// Levanta la app completa (REST y Socket.IO) sobre una base temporal
// rescuenet_test_fixtures, recorre el flujo de la demo y guarda lo que el servidor
// respondió y emitió. Antes de escribir valida cada ejemplo con su esquema Zod y
// normaliza lo que cambia en cada ejecución (UUID, horas, tokens, código de
// emparejamiento), para que los archivos solo cambien si cambia el contrato.
//
// Uso: npm run fixtures:generate (con el stack de Docker levantado).
import { writeFile, readdir, unlink, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { runMigrations } from '../src/platform/migrations.ts';
import { createServices } from '../src/services.ts';
import { hashPassword } from '../src/modules/auth/password.ts';
import { FIXTURE_SCHEMAS } from '../../shared/fixtures/schemas.ts';
import type { FixtureName } from '../../shared/fixtures/schemas.ts';
import { createEmptyTestDatabase } from '../tests/helpers/test-database.ts';
import { startApp } from '../tests/helpers/http-app.ts';
import type { JsonResponse } from '../tests/helpers/http-app.ts';
import { addBrigadist, addDisplaySession } from '../tests/helpers/fixtures.ts';
import { TestSocket } from '../tests/helpers/socket-client.ts';

const OUTPUT_DIR = join(import.meta.dirname, '../../shared/fixtures');
const ADMIN_PASSWORD = 'contrasena-de-ejemplo';
/** Hora base de las fechas normalizadas; se conserva su orden relativo. */
const BASE_TIME = Date.parse('2026-12-09T12:00:00.000Z');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const captured = new Map<FixtureName, unknown>();

function keep(name: FixtureName, value: unknown): void {
  captured.set(name, value);
}

function expectStatus(response: JsonResponse, status: number, what: string): unknown {
  if (response.status !== status) {
    throw new Error(`${what}: se esperaba ${status} y llegó ${response.status} ${JSON.stringify(response.body)}`);
  }
  return response.body;
}

async function main(): Promise<void> {
  const pool = await createEmptyTestDatabase('fixtures');
  await runMigrations(pool);
  await pool.query(
    `INSERT INTO users (username, display_name, role, password_hash) VALUES ('admin', 'Coordinación (ejemplo)', 'ADMIN', $1)`,
    [await hashPassword(ADMIN_PASSWORD)],
  );
  const brigadist = await addBrigadist(pool, 'B-01', 'OFF_DUTY');
  await addBrigadist(pool, 'B-02', 'AVAILABLE');
  const displayToken = await addDisplaySession(pool);
  const app = await startApp(createServices(pool));
  const sockets: TestSocket[] = [];

  try {
    keep('health', expectStatus(await app.request('GET', '/health'), 200, 'health'));

    // Sesión del administrador (CU-01).
    const grant = expectStatus(
      await app.request('POST', '/auth/login', { body: { username: 'admin', password: ADMIN_PASSWORD } }),
      200,
      'login',
    ) as { token: string };
    keep('session-grant.admin', grant);
    const admin = grant.token;
    keep('principal.admin', expectStatus(await app.request('GET', '/me', { token: admin }), 200, 'me'));
    keep('catalogs', expectStatus(await app.request('GET', '/catalogs', { token: admin }), 200, 'catalogs'));
    const adminSocket = new TestSocket(app.origin, { token: admin, protocol: 1 });
    sockets.push(adminSocket);
    await adminSocket.connected();

    // Emparejamiento del reloj (ADR-004).
    const created = expectStatus(await app.request('POST', '/pairing', { body: { deviceType: 'WATCH' } }), 201, 'pairing') as {
      pairingId: string;
      code: string;
      pollSecret: string;
    };
    keep('pairing-created', created);
    const claim = () => app.request('POST', `/pairing/${created.pairingId}/claim`, { body: { pollSecret: created.pollSecret } });
    keep('pairing-pending', expectStatus(await claim(), 202, 'claim pendiente'));
    keep(
      'pairing-approved.watch',
      expectStatus(
        await app.request('POST', '/pairing/approve', { token: admin, body: { code: created.code, brigadistId: brigadist.id } }),
        200,
        'approve',
      ),
    );
    const watchGrant = expectStatus(await claim(), 200, 'claim aprobado') as { token: string };
    keep('session-grant.watch', watchGrant);
    const watch = watchGrant.token;
    const watchSocket = new TestSocket(app.origin, { token: watch, protocol: 1 });
    sockets.push(watchSocket);
    await watchSocket.connected();

    // El brigadista entra en servicio y envía su ubicación.
    keep(
      'brigadist.availability',
      expectStatus(await app.request('PUT', '/me/availability', { token: watch, body: { availability: 'AVAILABLE' } }), 200, 'availability'),
    );
    keep('rt.brigadist-changed', (await adminSocket.waitFor('brigadist.changed', (p) => p.brigadist.id === brigadist.id)).payload);
    expectStatus(
      await app.request('POST', '/me/location', {
        token: watch,
        body: { latitude: 19.4361, longitude: -99.1402, accuracyM: 10, source: 'SIMULATED', recordedAt: new Date().toISOString() },
      }),
      204,
      'location',
    );
    keep('rt.brigadist-location', (await adminSocket.waitFor('brigadist.location')).payload);

    // D1: alta (CU-02) y un error de validación.
    const incidentId = '6f1c2a4e-9b7d-4e21-8a3f-0c5d7e9b1a24';
    const incident = {
      id: incidentId,
      typeCode: 'FIRE',
      priorityCode: 'HIGH',
      description: 'Simulación: humo visible en el segundo piso de un edificio de oficinas',
      location: { latitude: 19.4326, longitude: -99.1332, reference: 'Frente a la entrada principal' },
    };
    keep('incident-detail.registered', expectStatus(await app.request('POST', '/incidents', { token: admin, body: incident }), 201, 'alta'));
    keep('rt.incident-registered', (await adminSocket.waitFor('incident.registered')).payload);
    keep(
      'problem.validation-failed',
      expectStatus(await app.request('POST', '/incidents', { token: admin, body: { ...incident, id: 'no-es-uuid', description: '' } }), 400, 'alta inválida'),
    );

    // D2: cercanos y asignación (CU-05).
    keep(
      'brigadist-list.near',
      expectStatus(
        await app.request('GET', '/brigadists?availability=AVAILABLE&nearLat=19.4326&nearLon=-99.1332', { token: admin }),
        200,
        'cercanos',
      ),
    );
    keep(
      'command-result.assigned',
      expectStatus(
        await app.request('POST', `/incidents/${incidentId}/assignment`, { token: admin, body: { brigadistId: brigadist.id } }),
        200,
        'asignación',
      ),
    );
    keep('rt.incident-changed.assigned', (await adminSocket.waitFor('incident.changed', (p) => p.change === 'ASSIGNED')).payload);
    keep('rt.mission-assigned', (await watchSocket.waitFor('mission.assigned')).payload);
    keep('watch-snapshot.on-mission', expectStatus(await app.request('GET', '/me/mission', { token: watch }), 200, 'misión'));
    keep('incident-page.active', expectStatus(await app.request('GET', '/incidents', { token: admin }), 200, 'lista'));

    // Sube a crítico (alerta de E7 §4) y el reloj acepta.
    expectStatus(
      await app.request('PATCH', `/incidents/${incidentId}`, { token: admin, body: { priorityCode: 'CRITICAL' } }),
      200,
      'edición',
    );
    keep('rt.incident-changed.updated', (await adminSocket.waitFor('incident.changed', (p) => p.change === 'UPDATED')).payload);
    const stage = (token: string, body: object) => app.request('POST', `/incidents/${incidentId}/stage`, { token, body });
    expectStatus(await stage(watch, { target: 'ACCEPTED' }), 200, 'aceptar');
    keep('rt.mission-changed', (await watchSocket.waitFor('mission.changed', (p) => p.change === 'ACCEPTED')).payload);
    keep('problem.invalid-transition', expectStatus(await stage(watch, { target: 'ON_SITE' }), 409, 'transición inválida'));

    keep('operations-snapshot.admin', expectStatus(await app.request('GET', '/snapshot/operations', { token: admin }), 200, 'foto admin'));
    keep(
      'operations-snapshot.display',
      expectStatus(await app.request('GET', '/snapshot/operations', { token: displayToken }), 200, 'foto TV'),
    );

    // D4 y D5: avance, nota y cierre (CU-08).
    for (const target of ['EN_ROUTE', 'ON_SITE', 'CONTROLLED']) expectStatus(await stage(watch, { target }), 200, target);

    // Apoyo (CU-15, CU-09) y directorio (CU-20), en H7.2. Simulación: no se contacta a nadie.
    const support = expectStatus(
      await app.request('POST', `/incidents/${incidentId}/support-requests`, { token: watch, body: { supportType: 'MEDICAL' } }),
      201,
      'apoyo',
    ) as { id: string };
    keep('support-request.pending', support);
    keep('rt.support-requested', (await adminSocket.waitFor('support.requested')).payload);
    keep('support-request-list.pending', expectStatus(await app.request('GET', '/support-requests', { token: admin }), 200, 'apoyos'));
    keep(
      'support-request.resolved',
      expectStatus(
        await app.request('POST', `/support-requests/${support.id}/resolve`, {
          token: admin,
          body: { note: 'Simulación: se coordinó por radio' },
        }),
        200,
        'atender apoyo',
      ),
    );
    keep('rt.support-resolved', (await adminSocket.waitFor('support.resolved')).payload);
    keep('directory', expectStatus(await app.request('GET', '/reference/directory', { token: admin }), 200, 'directorio'));
    expectStatus(
      await app.request('POST', `/incidents/${incidentId}/notes`, {
        token: admin,
        body: { id: '2b8e4f6a-1c3d-4e5f-9a7b-8c9d0e1f2a3b', text: 'Simulación: se solicitó ventilar el área' },
      }),
      201,
      'nota',
    );
    expectStatus(await stage(admin, { target: 'CLOSED', note: 'Simulación: sin lesionados' }), 200, 'cierre');
    keep('rt.mission-ended', (await watchSocket.waitFor('mission.ended')).payload);
    keep('incident-detail.closed', expectStatus(await app.request('GET', `/incidents/${incidentId}`, { token: admin }), 200, 'detalle'));
    keep('incident-events.closed', expectStatus(await app.request('GET', `/incidents/${incidentId}/events`, { token: admin }), 200, 'bitácora'));
  } finally {
    for (const socket of sockets) socket.close();
    await app.close();
    await pool.end();
  }

  await writeFixtures();
}

/** Valida, normaliza y escribe; borra ejemplos que ya no están en el mapa. */
async function writeFixtures(): Promise<void> {
  const names = Object.keys(FIXTURE_SCHEMAS) as FixtureName[];
  const missing = names.filter((name) => !captured.has(name));
  if (missing.length > 0) throw new Error(`No se capturaron: ${missing.join(', ')}`);

  for (const name of names) FIXTURE_SCHEMAS[name].parse(captured.get(name));
  const normalized = normalize(names.map((name) => captured.get(name)));

  await mkdir(OUTPUT_DIR, { recursive: true });
  for (const file of await readdir(OUTPUT_DIR)) {
    if (file.endsWith('.json') && !names.includes(file.slice(0, -'.json'.length) as FixtureName)) {
      await unlink(join(OUTPUT_DIR, file));
    }
  }
  for (const [index, name] of names.entries()) {
    FIXTURE_SCHEMAS[name].parse(normalized[index]);
    await writeFile(join(OUTPUT_DIR, `${name}.json`), `${JSON.stringify(normalized[index], null, 2)}\n`);
  }
  console.log(`${names.length} ejemplos escritos en shared/fixtures/`);
}

/**
 * Sustituye en todos los ejemplos a la vez, para que un mismo valor quede igual en
 * todos: UUID por UUID estables en orden de aparición, horas por horas estables
 * en el mismo orden relativo, y secretos por textos fijos.
 */
function normalize(values: unknown[]): unknown[] {
  const uuids = new Map<string, string>();
  const times = new Set<string>();
  walk(values, (_key, value) => {
    if (UUID.test(value) && !uuids.has(value)) {
      uuids.set(value, `00000000-0000-4000-8000-${String(uuids.size + 1).padStart(12, '0')}`);
    }
    if (ISO_TIME.test(value)) times.add(value);
    return value;
  });
  const sortedTimes = [...times].sort((a, b) => Date.parse(a) - Date.parse(b));
  const timeMap = new Map(sortedTimes.map((time, i) => [time, new Date(BASE_TIME + i * 1000).toISOString()]));

  return walk(values, (key, value) => {
    if (key === 'token') return 'token-de-ejemplo-normalizado';
    if (key === 'pollSecret') return 'secreto-de-consulta-de-ejemplo-normalizado-0000';
    if (key === 'code' && /^[0-9]{6}$/.test(value)) return '123456';
    return uuids.get(value) ?? timeMap.get(value) ?? value;
  }) as unknown[];
}

/** Recorre el JSON y reemplaza cada texto con `replace(clave, texto)`. */
function walk(value: unknown, replace: (key: string | undefined, text: string) => string, key?: string): unknown {
  if (typeof value === 'string') return replace(key, value);
  if (Array.isArray(value)) return value.map((item) => walk(item, replace));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, replace, k)]));
  }
  return value;
}

await main();
