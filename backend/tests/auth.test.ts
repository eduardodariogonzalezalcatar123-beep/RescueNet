// Módulo auth contra PostgreSQL real y HTTP real (ADR-004, docs/06 §2.1 y §5).
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { runMigrations } from '../src/platform/migrations.ts';
import type { Pool } from '../src/platform/db.ts';
import { AuthService } from '../src/modules/auth/index.ts';
import { createServices } from '../src/services.ts';
import { hashPassword } from '../src/modules/auth/password.ts';
import { PairingApproved, PairingCreated, PairingPending, Principal, SessionGrant } from '../../shared/contracts/auth.ts';
import { Catalogs, DEFAULT_MAP_DEFAULTS } from '../../shared/contracts/catalogs.ts';
import { Problem } from '../../shared/contracts/problem.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';
import { startApp } from './helpers/http-app.ts';
import type { TestApp } from './helpers/http-app.ts';

const PASSWORD = 'contrasena-de-prueba';

describe('auth (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let brigadistId: string;
  let app: TestApp;
  let services: ReturnType<typeof createServices>;

  before(async () => {
    pool = await createEmptyTestDatabase('auth');
    await runMigrations(pool);
    await pool.query(
      `INSERT INTO users (username, display_name, role, password_hash) VALUES ('admin', 'Coordinación', 'ADMIN', $1)`,
      [await hashPassword(PASSWORD)],
    );
    const user = await pool.query(
      `INSERT INTO users (username, display_name, role) VALUES ('b01', 'Brigadista Alfa', 'BRIGADIST') RETURNING id`,
    );
    brigadistId = user.rows[0].id;
    await pool.query(`INSERT INTO brigadists (user_id, call_sign) VALUES ($1, 'B-01')`, [brigadistId]);
  });
  after(() => pool?.end());

  // Cada prueba con una app nueva: los limitadores en memoria empiezan en cero.
  beforeEach(async () => {
    await app?.close();
    services = createServices(pool);
    app = await startApp(services);
  });
  after(() => app?.close());

  async function loginAdmin(): Promise<string> {
    const response = await app.request('POST', '/auth/login', { body: { username: 'admin', password: PASSWORD } });
    assert.equal(response.status, 200);
    return SessionGrant.parse(response.body).token;
  }

  function assertProblem(response: { status: number; headers: Headers; body: unknown }, status: number, code: string) {
    assert.equal(response.status, status, JSON.stringify(response.body));
    assert.match(response.headers.get('content-type') ?? '', /application\/problem\+json/);
    assert.equal(Problem.parse(response.body).code, code);
  }

  describe('login, sesión y logout', () => {
    it('el administrador entra y /me devuelve su principal', async () => {
      const response = await app.request('POST', '/auth/login', { body: { username: 'ADMIN', password: PASSWORD } });
      const grant = SessionGrant.parse(response.body);
      assert.equal(grant.principal.role, 'ADMIN');
      assert.equal(grant.principal.deviceType, 'PHONE');
      assert.equal(grant.principal.user?.displayName, 'Coordinación');

      const me = await app.request('GET', '/me', { token: grant.token });
      assert.deepEqual(Principal.parse(me.body), grant.principal);
    });

    it('el token se guarda solo como hash', async () => {
      const token = await loginAdmin();
      const { rowCount } = await pool.query('SELECT 1 FROM sessions WHERE token_hash = $1', [token]);
      assert.equal(rowCount, 0);
    });

    it('mismo error para usuario inexistente y contraseña incorrecta', async () => {
      const wrongPassword = await app.request('POST', '/auth/login', { body: { username: 'admin', password: 'otra-cosa-123' } });
      const unknownUser = await app.request('POST', '/auth/login', { body: { username: 'nadie', password: PASSWORD } });
      assertProblem(wrongPassword, 401, 'UNAUTHENTICATED');
      assertProblem(unknownUser, 401, 'UNAUTHENTICATED');
      assert.deepEqual(wrongPassword.body, unknownUser.body);
    });

    it('un brigadista no puede entrar con contraseña: se empareja', async () => {
      assertProblem(await app.request('POST', '/auth/login', { body: { username: 'b01', password: PASSWORD } }), 401, 'UNAUTHENTICATED');
    });

    it('valida el cuerpo: 400 con el campo inválido', async () => {
      const response = await app.request('POST', '/auth/login', { body: { username: 'ad', password: PASSWORD, extra: 1 } });
      assertProblem(response, 400, 'VALIDATION_FAILED');
      const paths = Problem.parse(response.body).errors?.map((e) => e.path) ?? [];
      assert.ok(paths.includes('username'));
    });

    it('JSON mal formado: 400 VALIDATION_FAILED', async () => {
      assertProblem(await app.request('POST', '/auth/login', { rawBody: '{"username":' }), 400, 'VALIDATION_FAILED');
    });

    it('5 fallos por usuario bloquean el login, incluso con la contraseña correcta (429 + Retry-After)', async () => {
      for (let i = 0; i < 5; i++) {
        assertProblem(await app.request('POST', '/auth/login', { body: { username: 'admin', password: 'mal-mal-mal' } }), 401, 'UNAUTHENTICATED');
      }
      const blocked = await app.request('POST', '/auth/login', { body: { username: 'admin', password: PASSWORD } });
      assertProblem(blocked, 429, 'RATE_LIMITED');
      assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    });

    it('logout publica SessionRevoked después de revocar, para cerrar sus sockets (E7 §1.2)', async () => {
      const token = await loginAdmin();
      const sessionId = Principal.parse((await app.request('GET', '/me', { token })).body).sessionId;
      const revoked: string[] = [];
      services.bus.subscribe((fact) => {
        if (fact.type === 'SessionRevoked') revoked.push(fact.sessionId);
      });
      assert.equal((await app.request('POST', '/auth/logout', { token })).status, 204);
      assert.deepEqual(revoked, [sessionId]);
      const { rows } = await pool.query('SELECT revoked_at FROM sessions WHERE id = $1', [sessionId]);
      assert.ok(rows[0].revoked_at, 'ya estaba revocada en la base al publicarse');
    });

    it('logout revoca la sesión', async () => {
      const token = await loginAdmin();
      assert.equal((await app.request('POST', '/auth/logout', { token })).status, 204);
      assertProblem(await app.request('GET', '/me', { token }), 401, 'UNAUTHENTICATED');
    });

    it('sin token o con token inventado: 401', async () => {
      assertProblem(await app.request('GET', '/me'), 401, 'UNAUTHENTICATED');
      assertProblem(await app.request('GET', '/me', { token: 'inventado' }), 401, 'UNAUTHENTICATED');
    });

    it('un usuario desactivado pierde sus sesiones', async () => {
      const token = await loginAdmin();
      await pool.query(`UPDATE users SET active = false WHERE username = 'admin'`);
      try {
        assertProblem(await app.request('GET', '/me', { token }), 401, 'UNAUTHENTICATED');
      } finally {
        await pool.query(`UPDATE users SET active = true WHERE username = 'admin'`);
      }
    });

    it('ruta inexistente: 404 en formato RFC 9457', async () => {
      assertProblem(await app.request('GET', '/no-existe'), 404, 'NOT_FOUND');
    });
  });

  describe('emparejamiento', () => {
    async function createPairing(deviceType: 'WATCH' | 'TV') {
      const response = await app.request('POST', '/pairing', { body: { deviceType } });
      assert.equal(response.status, 201);
      return PairingCreated.parse(response.body);
    }

    function claim(pairingId: string, pollSecret: string) {
      return app.request('POST', `/pairing/${pairingId}/claim`, { body: { pollSecret } });
    }

    it('reloj: código → pendiente → aprobación con brigadista → token una sola vez', async () => {
      const admin = await loginAdmin();
      const pairing = await createPairing('WATCH');

      const pending = await claim(pairing.pairingId, pairing.pollSecret);
      assert.equal(pending.status, 202);
      PairingPending.parse(pending.body);

      const approved = await app.request('POST', '/pairing/approve', { token: admin, body: { code: pairing.code, brigadistId } });
      assert.equal(approved.status, 200);
      const approval = PairingApproved.parse(approved.body);
      assert.equal(approval.brigadist?.callSign, 'B-01');

      const granted = await claim(pairing.pairingId, pairing.pollSecret);
      assert.equal(granted.status, 200);
      const grant = SessionGrant.parse(granted.body);
      assert.equal(grant.principal.role, 'BRIGADIST');
      assert.equal(grant.principal.deviceType, 'WATCH');
      assert.deepEqual(grant.principal.brigadist, { id: brigadistId, callSign: 'B-01', displayName: 'Brigadista Alfa' });

      // El token se entrega una sola vez.
      assertProblem(await claim(pairing.pairingId, pairing.pollSecret), 410, 'PAIRING_EXPIRED');
      assert.equal(Principal.parse((await app.request('GET', '/me', { token: grant.token })).body).role, 'BRIGADIST');
    });

    it('TV: aprobación sin brigadista → sesión DISPLAY sin usuario', async () => {
      const admin = await loginAdmin();
      const pairing = await createPairing('TV');
      const approved = await app.request('POST', '/pairing/approve', { token: admin, body: { code: pairing.code } });
      assert.equal(PairingApproved.parse(approved.body).deviceType, 'TV');

      const grant = SessionGrant.parse((await claim(pairing.pairingId, pairing.pollSecret)).body);
      assert.equal(grant.principal.role, 'DISPLAY');
      assert.equal(grant.principal.user, undefined);
      assert.equal(grant.principal.brigadist, undefined);
    });

    it('reloj sin brigadistId, o TV con brigadistId: 400', async () => {
      const admin = await loginAdmin();
      const watch = await createPairing('WATCH');
      assertProblem(await app.request('POST', '/pairing/approve', { token: admin, body: { code: watch.code } }), 400, 'VALIDATION_FAILED');
      const tv = await createPairing('TV');
      assertProblem(
        await app.request('POST', '/pairing/approve', { token: admin, body: { code: tv.code, brigadistId } }),
        400,
        'VALIDATION_FAILED',
      );
    });

    it('solo un administrador aprueba: un reloj recibe 403', async () => {
      const admin = await loginAdmin();
      const first = await createPairing('WATCH');
      await app.request('POST', '/pairing/approve', { token: admin, body: { code: first.code, brigadistId } });
      const watchToken = SessionGrant.parse((await claim(first.pairingId, first.pollSecret)).body).token;

      const other = await createPairing('TV');
      assertProblem(await app.request('POST', '/pairing/approve', { token: watchToken, body: { code: other.code } }), 403, 'FORBIDDEN');
    });

    it('secreto incorrecto: 401; id inexistente o mal formado: 404', async () => {
      const pairing = await createPairing('TV');
      assertProblem(await claim(pairing.pairingId, 'no-es-el-secreto'), 401, 'UNAUTHENTICATED');
      assertProblem(await claim('00000000-0000-4000-8000-000000000000', pairing.pollSecret), 404, 'NOT_FOUND');
      assertProblem(await claim('no-es-un-uuid', pairing.pollSecret), 404, 'NOT_FOUND');
    });

    it('un código caducado no se aprueba (404) y el dispositivo recibe 410', async () => {
      const admin = await loginAdmin();
      const pairing = await createPairing('TV');
      await pool.query(`UPDATE pairing_requests SET expires_at = now() - interval '1 second' WHERE id = $1`, [pairing.pairingId]);
      assertProblem(await app.request('POST', '/pairing/approve', { token: admin, body: { code: pairing.code } }), 404, 'NOT_FOUND');
      assertProblem(await claim(pairing.pairingId, pairing.pollSecret), 410, 'PAIRING_EXPIRED');
    });

    it('un reloj nuevo cierra la sesión del reloj anterior del mismo brigadista (H5-E1)', async () => {
      const admin = await loginAdmin();
      async function pairWatch(): Promise<string> {
        const pairing = await createPairing('WATCH');
        await app.request('POST', '/pairing/approve', { token: admin, body: { code: pairing.code, brigadistId } });
        return SessionGrant.parse((await claim(pairing.pairingId, pairing.pollSecret)).body).token;
      }
      const first = await pairWatch();
      const firstSession = Principal.parse((await app.request('GET', '/me', { token: first })).body).sessionId;
      const revoked: string[] = [];
      services.bus.subscribe((fact) => {
        if (fact.type === 'SessionRevoked') revoked.push(fact.sessionId);
      });

      const second = await pairWatch();
      assertProblem(await app.request('GET', '/me', { token: first }), 401, 'UNAUTHENTICATED');
      assert.equal((await app.request('GET', '/me', { token: second })).status, 200);
      assert.ok(revoked.includes(firstSession), 'se publica SessionRevoked: su socket se corta (E7 §1.2)');

      // Una TV o el administrador no cierran el reloj.
      const tv = await createPairing('TV');
      await app.request('POST', '/pairing/approve', { token: admin, body: { code: tv.code } });
      assert.equal((await claim(tv.pairingId, tv.pollSecret)).status, 200);
      assert.equal((await app.request('GET', '/me', { token: second })).status, 200);
      assert.equal((await app.request('GET', '/me', { token: admin })).status, 200);
    });

    it('dos consultas simultáneas tras aprobar: solo una recibe el token', async () => {
      const admin = await loginAdmin();
      const pairing = await createPairing('TV');
      await app.request('POST', '/pairing/approve', { token: admin, body: { code: pairing.code } });
      const results = await Promise.all([claim(pairing.pairingId, pairing.pollSecret), claim(pairing.pairingId, pairing.pollSecret)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 410]);
    });

    it('5 códigos incorrectos por sesión bloquean la aprobación (429)', async () => {
      const admin = await loginAdmin();
      for (let i = 0; i < 5; i++) {
        assertProblem(await app.request('POST', '/pairing/approve', { token: admin, body: { code: '000000' } }), 404, 'NOT_FOUND');
      }
      assertProblem(await app.request('POST', '/pairing/approve', { token: admin, body: { code: '000000' } }), 429, 'RATE_LIMITED');
    });

    it('más de 10 códigos por IP en 5 minutos: 429', async () => {
      for (let i = 0; i < 10; i++) await createPairing('TV');
      assertProblem(await app.request('POST', '/pairing', { body: { deviceType: 'TV' } }), 429, 'RATE_LIMITED');
    });
  });

  describe('catálogos', () => {
    it('exigen sesión y cumplen el contrato con las etiquetas aprobadas', async () => {
      assertProblem(await app.request('GET', '/catalogs'), 401, 'UNAUTHENTICATED');
      const response = await app.request('GET', '/catalogs', { token: await loginAdmin() });
      const catalogs = Catalogs.parse(response.body);
      assert.deepEqual(catalogs.priorityLevels.map((p) => p.code), ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
      assert.equal(catalogs.incidentTypes.find((t) => t.code === 'FIRE')?.iconKey, 'fire');
      assert.equal(catalogs.stages.length, 9);
      assert.equal(catalogs.stages.filter((s) => !s.active).length, 2);
      assert.equal(catalogs.supportTypes.find((s) => s.code === 'STAFF')?.label, 'Refuerzo de personal');
      assert.deepEqual(catalogs.mapDefaults, DEFAULT_MAP_DEFAULTS, 'sin zona configurada, la de omisión');
    });

    it('entregan la zona de la demo configurada (H7-A)', async () => {
      // Monterrey: una ciudad cualquiera, solo para la prueba.
      const area = { center: { latitude: 25.6866, longitude: -100.3161 }, zoom: 15 };
      const configured = await startApp({ ...services, mapDefaults: area });
      try {
        const response = await configured.request('GET', '/catalogs', { token: await loginAdmin() });
        assert.deepEqual(Catalogs.parse(response.body).mapDefaults, area);
      } finally {
        await configured.close();
      }
    });
  });
});
