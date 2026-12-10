// Ejecutor de migraciones propio (ADR-006, decisión H2-B): archivos .sql numerados
// en backend/migrations, aplicados en orden, cada uno en su propia transacción.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTransaction } from './db.ts';
import type { Pool } from './db.ts';

/** Nombre: cuatro dígitos, guion bajo y descripción, p. ej. 0001_initial_schema.sql (docs/09 §A.1). */
const MIGRATION_FILE = /^(\d{4})_[a-z0-9_]+\.sql$/;

/**
 * Clave del bloqueo consultivo: si dos backends arrancan a la vez, el segundo
 * espera a que el primero termine en lugar de aplicar la misma migración.
 */
const MIGRATION_LOCK_KEY = 72_0001;

export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

export interface MigrationResult {
  readonly applied: readonly string[];
  readonly alreadyApplied: number;
}

export async function runMigrations(pool: Pool, dir: string = DEFAULT_MIGRATIONS_DIR): Promise<MigrationResult> {
  const files = await listMigrationFiles(dir);
  const lockClient = await pool.connect();
  try {
    await lockClient.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await lockClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       text        PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    const { rows } = await lockClient.query<{ name: string }>('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((row) => row.name));

    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(join(dir, file), 'utf8');
      await withTransaction(pool, async (client) => {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      });
      applied.push(file);
    }
    return { applied, alreadyApplied: done.size };
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    lockClient.release();
  }
}

async function listMigrationFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir);
  const files = entries.filter((name) => name.endsWith('.sql'));
  const invalid = files.filter((name) => !MIGRATION_FILE.test(name));
  if (invalid.length > 0) {
    throw new Error(`Nombres de migración inválidos en ${dir}: ${invalid.join(', ')} (formato: 0001_descripcion.sql)`);
  }
  const numbers = files.map((name) => name.split('_')[0]);
  const duplicated = numbers.filter((number, index) => numbers.indexOf(number) !== index);
  if (duplicated.length > 0) {
    throw new Error(`Números de migración repetidos: ${[...new Set(duplicated)].join(', ')}`);
  }
  // Con cuatro dígitos fijos, el orden numérico coincide con el alfabético; se ordena por número por claridad.
  return files.sort((a, b) => Number(a.split('_')[0]) - Number(b.split('_')[0]));
}
