// Datos ficticios de demo (docs/09 §A.1, decisión H2-D). Se ejecutan con un comando
// explícito, nunca al arrancar:  npm run db:seed   (desde la raíz, con el stack levantado).
//
// - 1 administrador con la contraseña SEED_DEMO_PASSWORD de infrastructure/docker/.env.
// - 3 brigadistas (unidades B-01…B-03) sin contraseña: entran por emparejamiento (ADR-004).
// Nombres ficticios (RNF-09). Idempotente: volver a ejecutarlo no duplica ni cambia nada.
import { createPool, withTransaction } from '../src/platform/db.ts';
import { hostDatabaseUrl } from '../src/platform/database-url.ts';
import { hashPassword } from '../src/modules/auth/password.ts';

const ADMIN = { username: 'admin', displayName: 'Coordinación (demo)' };
const BRIGADISTS = [
  { username: 'b01', displayName: 'Brigadista Alfa', callSign: 'B-01' },
  { username: 'b02', displayName: 'Brigadista Bravo', callSign: 'B-02' },
  { username: 'b03', displayName: 'Brigadista Charlie', callSign: 'B-03' },
];

const password = process.env.SEED_DEMO_PASSWORD;
if (!password || password.length < 8) {
  console.error('Define SEED_DEMO_PASSWORD (mínimo 8 caracteres) en infrastructure/docker/.env');
  process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL ?? hostDatabaseUrl(process.env);
if (!databaseUrl) {
  console.error('Falta POSTGRES_PASSWORD (infrastructure/docker/.env) o DATABASE_URL');
  process.exit(1);
}

const pool = createPool(databaseUrl);
try {
  const created = await withTransaction(pool, async (client) => {
    const names: string[] = [];
    const admin = await client.query(
      `INSERT INTO users (username, display_name, role, password_hash)
       VALUES ($1, $2, 'ADMIN', $3)
       ON CONFLICT ((lower(username))) DO NOTHING
       RETURNING username`,
      [ADMIN.username, ADMIN.displayName, await hashPassword(password)],
    );
    names.push(...admin.rows.map((row: { username: string }) => row.username));

    for (const brigadist of BRIGADISTS) {
      const user = await client.query<{ id: string }>(
        `INSERT INTO users (username, display_name, role)
         VALUES ($1, $2, 'BRIGADIST')
         ON CONFLICT ((lower(username))) DO NOTHING
         RETURNING id`,
        [brigadist.username, brigadist.displayName],
      );
      const userId = user.rows[0]?.id;
      if (!userId) continue; // Ya existía.
      await client.query('INSERT INTO brigadists (user_id, call_sign) VALUES ($1, $2)', [userId, brigadist.callSign]);
      names.push(`${brigadist.username} (${brigadist.callSign})`);
    }
    return names;
  });
  console.log(created.length > 0 ? `Semillas creadas: ${created.join(', ')}` : 'Semillas: ya existían, sin cambios');
} catch (error) {
  console.error('No se pudieron crear las semillas:', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
