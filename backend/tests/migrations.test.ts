// Migraciones y restricciones clave del modelo E5, contra PostgreSQL real.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_MIGRATIONS_DIR, runMigrations } from '../src/platform/migrations.ts';
import { withTransaction } from '../src/platform/db.ts';
import type { Pool } from '../src/platform/db.ts';
import { createEmptyTestDatabase, skipWithoutDatabase } from './helpers/test-database.ts';

describe('migraciones (PostgreSQL real)', { skip: skipWithoutDatabase }, () => {
  let pool: Pool;
  let allMigrations: string[];
  before(async () => {
    pool = await createEmptyTestDatabase('migrations');
    allMigrations = (await readdir(DEFAULT_MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();
  });
  after(() => pool?.end());

  it('aplica todas las migraciones en orden sobre una base vacía y una segunda ejecución no hace nada', async () => {
    const first = await runMigrations(pool);
    assert.deepEqual(first.applied, allMigrations);
    const second = await runMigrations(pool);
    assert.deepEqual(second, { applied: [], alreadyApplied: allMigrations.length });
  });

  it('carga los catálogos de E5 §3.5', async () => {
    const types = await pool.query('SELECT code FROM incident_types ORDER BY code');
    assert.deepEqual(types.rows.map((r) => r.code), ['ACCIDENT', 'EMERGENCY', 'FIRE', 'RISK']);
    const priorities = await pool.query('SELECT code, color_hex FROM priority_levels ORDER BY rank');
    assert.deepEqual(priorities.rows.map((r) => r.code), ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
    // 0002: colores provisionales, todos presentes.
    assert.ok(priorities.rows.every((r) => /^#[0-9A-F]{6}$/.test(r.color_hex)));
  });

  it('dos ejecuciones simultáneas aplican cada migración una sola vez (bloqueo consultivo)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rescuenet-mig-'));
    try {
      await writeFile(join(dir, '0001_uno.sql'), 'CREATE TABLE concurrencia_prueba (id int);');
      await pool.query('DROP TABLE IF EXISTS schema_migrations');
      const [a, b] = await Promise.all([runMigrations(pool, dir), runMigrations(pool, dir)]);
      assert.equal(a.applied.length + b.applied.length, 1);
    } finally {
      await rm(dir, { recursive: true });
      // Restaura el registro del esquema real para las pruebas siguientes.
      await pool.query('DROP TABLE concurrencia_prueba; DELETE FROM schema_migrations;');
      await pool.query('INSERT INTO schema_migrations (name) SELECT unnest($1::text[])', [allMigrations]);
    }
  });

  it('una migración que falla no deja cambios a medias ni se registra', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rescuenet-mig-'));
    try {
      await writeFile(join(dir, '0001_initial_schema.sql'), '-- ya aplicada');
      await writeFile(join(dir, '0002_rota.sql'), 'CREATE TABLE a_medias (id int); SELECT * FROM no_existe;');
      await assert.rejects(runMigrations(pool, dir), /no_existe/);
      const table = await pool.query("SELECT to_regclass('a_medias') AS t");
      assert.equal(table.rows[0].t, null);
      const registered = await pool.query("SELECT 1 FROM schema_migrations WHERE name = '0002_rota.sql'");
      assert.equal(registered.rowCount, 0);
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it('rechaza nombres de migración inválidos', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'rescuenet-mig-'));
    try {
      await writeFile(join(dir, '1_sin_ceros.sql'), 'SELECT 1;');
      await assert.rejects(runMigrations(pool, dir), /Nombres de migración inválidos/);
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  describe('restricciones del modelo', () => {
    let adminId: string;
    let brigadistId: string;
    let incidentId: string;

    before(async () => {
      const admin = await pool.query(
        `INSERT INTO users (username, display_name, role, password_hash) VALUES ('adm', 'Adm', 'ADMIN', 'x') RETURNING id`,
      );
      adminId = admin.rows[0].id;
      const user = await pool.query(
        `INSERT INTO users (username, display_name, role) VALUES ('bri', 'Bri', 'BRIGADIST') RETURNING id`,
      );
      brigadistId = user.rows[0].id;
      await pool.query(`INSERT INTO brigadists (user_id, call_sign) VALUES ($1, 'B-99')`, [brigadistId]);
      incidentId = randomUUID();
      await pool.query(
        `INSERT INTO incidents (id, type_code, priority_code, description, latitude, longitude, created_by)
         VALUES ($1, 'FIRE', 'HIGH', 'Prueba', 19.43, -99.13, $2)`,
        [incidentId, adminId],
      );
    });

    it('genera folios INC-000001 consecutivos', async () => {
      const { rows } = await pool.query('SELECT folio FROM incidents WHERE id = $1', [incidentId]);
      assert.match(rows[0].folio, /^INC-\d{6}$/);
    });

    it('la bitácora es de solo agregar (trigger, D-07)', async () => {
      const inserted = await pool.query(
        `INSERT INTO incident_events (incident_id, event_type, actor_user_id, actor_role, device_type, incident_version)
         VALUES ($1, 'INCIDENT_REGISTERED', $2, 'ADMIN', 'PHONE', 1) RETURNING id`,
        [incidentId, adminId],
      );
      const eventId = inserted.rows[0].id;
      await assert.rejects(pool.query(`UPDATE incident_events SET details = '{}' WHERE id = $1`, [eventId]), /solo agregar/);
      await assert.rejects(pool.query('DELETE FROM incident_events WHERE id = $1', [eventId]), /solo agregar/);
    });

    it('impide dos asignaciones activas para el mismo incidente o brigadista (ADR-010)', async () => {
      await pool.query(
        `INSERT INTO assignments (incident_id, brigadist_id, assigned_by) VALUES ($1, $2, $3)`,
        [incidentId, brigadistId, adminId],
      );
      await assert.rejects(
        pool.query(`INSERT INTO assignments (incident_id, brigadist_id, assigned_by) VALUES ($1, $2, $3)`, [
          incidentId,
          brigadistId,
          adminId,
        ]),
        /one_active_assignment_per_(incident|brigadist)/,
      );
    });

    it('exige contraseña solo a los administradores', async () => {
      await assert.rejects(
        pool.query(`INSERT INTO users (username, display_name, role) VALUES ('adm2', 'A', 'ADMIN')`),
        /users_password_only_for_admin/,
      );
      await assert.rejects(
        pool.query(`INSERT INTO users (username, display_name, role, password_hash) VALUES ('b2', 'B', 'BRIGADIST', 'x')`),
        /users_password_only_for_admin/,
      );
    });

    it('el nombre de usuario es único sin distinguir mayúsculas', async () => {
      await assert.rejects(
        pool.query(`INSERT INTO users (username, display_name, role, password_hash) VALUES ('ADM', 'Otro', 'ADMIN', 'x')`),
        /users_username_unique/,
      );
    });

    it('cada rol de sesión va con su dispositivo y solo la TV no tiene usuario', async () => {
      await assert.rejects(
        pool.query(`INSERT INTO sessions (token_hash, user_id, role, device_type) VALUES ('h1', $1, 'ADMIN', 'TV')`, [adminId]),
        /sessions_role_device/,
      );
      await assert.rejects(
        pool.query(`INSERT INTO sessions (token_hash, role, device_type) VALUES ('h2', 'ADMIN', 'PHONE')`),
        /sessions_user_unless_display/,
      );
      await pool.query(`INSERT INTO sessions (token_hash, role, device_type) VALUES ('h3', 'DISPLAY', 'TV')`);
    });

    it('withTransaction revierte todo si algo falla', async () => {
      await assert.rejects(
        withTransaction(pool, async (client) => {
          await client.query(`INSERT INTO users (username, display_name, role, password_hash) VALUES ('txn', 'T', 'ADMIN', 'x')`);
          throw new Error('fallo a propósito');
        }),
        /fallo a propósito/,
      );
      const { rowCount } = await pool.query(`SELECT 1 FROM users WHERE username = 'txn'`);
      assert.equal(rowCount, 0);
    });
  });
});
