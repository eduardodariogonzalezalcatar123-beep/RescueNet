// Acceso a PostgreSQL con `pg` y SQL escrito a mano (ADR-006).
import pg from 'pg';

export type Pool = pg.Pool;
/** Cliente de una transacción abierta: los repositorios lo reciben como parámetro. */
export type DbClient = pg.PoolClient;
/** El pool o una conexión dentro de una transacción. */
export type Queryable = Pool | DbClient;

export function createPool(databaseUrl: string): Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  // Un cliente inactivo que pierde la conexión emite "error"; sin este manejador
  // el proceso terminaría. El pool lo descarta y abre otro en la siguiente petición.
  pool.on('error', (error) => console.error('PostgreSQL: error en un cliente inactivo del pool:', error.message));
  return pool;
}

/**
 * Ejecuta `work` dentro de una transacción: BEGIN, COMMIT si termina bien,
 * ROLLBACK si lanza. El error original se propaga siempre.
 */
export async function withTransaction<T>(pool: Pool, work: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  // Si ROLLBACK falla, la conexión quedó inservible y se descarta en lugar de volver al pool.
  let brokenConnection: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch((rollbackError: unknown) => {
      brokenConnection = rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
    });
    throw error; // Siempre el error original.
  } finally {
    client.release(brokenConnection);
  }
}
