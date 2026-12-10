// Bases de datos de pruebas `rescuenet_test_<archivo>` en el PostgreSQL de Docker (decisión H2-C).
// Una por archivo de pruebas: node --test ejecuta los archivos en paralelo y cada uno
// vacía su base al empezar, así que no pueden compartirla.
// Las credenciales salen de infrastructure/docker/.env (el script `test` lo carga) o de
// TEST_DATABASE_URL. Sin ninguna de las dos, las pruebas de integración se omiten.
import pg from 'pg';
import { createPool } from '../../src/platform/db.ts';
import type { Pool } from '../../src/platform/db.ts';
import { hostDatabaseUrl } from '../../src/platform/database-url.ts';

const TEST_DATABASE = 'rescuenet_test';

/** URL base de pruebas; cada archivo la deriva añadiendo su sufijo al nombre de la base. */
const testDatabaseUrl: string | undefined = process.env.TEST_DATABASE_URL ?? hostDatabaseUrl(process.env, TEST_DATABASE);

/** Motivo para omitir, o false si hay base de pruebas configurada. */
export const skipWithoutDatabase: string | false = testDatabaseUrl
  ? false
  : 'sin base de pruebas: define POSTGRES_PASSWORD en infrastructure/docker/.env o TEST_DATABASE_URL';

/**
 * Crea `rescuenet_test_<suffix>` si no existe y deja su esquema `public` vacío.
 * Cada archivo de pruebas usa su propio sufijo y empieza así desde cero.
 */
export async function createEmptyTestDatabase(suffix: string): Promise<Pool> {
  if (!testDatabaseUrl) throw new Error(String(skipWithoutDatabase));
  if (!/^[a-z0-9_]+$/.test(suffix)) throw new Error(`Sufijo de base de pruebas inválido: "${suffix}"`);
  const url = new URL(testDatabaseUrl);
  url.pathname = `${url.pathname}_${suffix}`;
  await ensureDatabaseExists(url.toString());

  const pool = createPool(url.toString());
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  return pool;
}

async function ensureDatabaseExists(url: string): Promise<void> {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  // Nunca se vacía una base que no sea de pruebas.
  if (!name.includes('_test_')) throw new Error(`El nombre de la base de pruebas debe contener "_test_": "${name}"`);

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (rowCount === 0) {
      // CREATE DATABASE no admite parámetros: el nombre se cita como identificador.
      await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
    }
  } finally {
    await client.end();
  }
}
