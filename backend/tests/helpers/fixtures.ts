// Datos de prueba directos en la base: usuarios y sesiones sin pasar por login ni emparejamiento
// (esos flujos ya se prueban en auth.test.ts).
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from '../../src/platform/db.ts';

export async function addAdmin(pool: Pool, username = 'admin'): Promise<{ id: string; token: string }> {
  // El hash no se usa: estas sesiones no entran por login.
  const { rows } = await pool.query(
    `INSERT INTO users (username, display_name, role, password_hash) VALUES ($1, 'Coordinación', 'ADMIN', 'scrypt$no-usado') RETURNING id`,
    [username],
  );
  return { id: rows[0].id, token: await addSession(pool, 'ADMIN', rows[0].id) };
}

export async function addBrigadist(
  pool: Pool,
  callSign: string,
  availability: 'AVAILABLE' | 'OFF_DUTY' = 'AVAILABLE',
): Promise<{ id: string; token: string; callSign: string }> {
  const { rows } = await pool.query(
    `INSERT INTO users (username, display_name, role) VALUES ($1, $2, 'BRIGADIST') RETURNING id`,
    [`u${callSign.toLowerCase().replace(/[^a-z0-9]/g, '')}`, `Brigadista ${callSign}`],
  );
  await pool.query(`INSERT INTO brigadists (user_id, call_sign, availability) VALUES ($1, $2, $3)`, [rows[0].id, callSign, availability]);
  return { id: rows[0].id, token: await addSession(pool, 'BRIGADIST', rows[0].id), callSign };
}

export async function addDisplaySession(pool: Pool): Promise<string> {
  return addSession(pool, 'DISPLAY', null);
}

async function addSession(pool: Pool, role: 'ADMIN' | 'BRIGADIST' | 'DISPLAY', userId: string | null): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const deviceType = { ADMIN: 'PHONE', BRIGADIST: 'WATCH', DISPLAY: 'TV' }[role];
  await pool.query(`INSERT INTO sessions (token_hash, user_id, role, device_type) VALUES ($1, $2, $3, $4)`, [
    createHash('sha256').update(token).digest('hex'),
    userId,
    role,
    deviceType,
  ]);
  return token;
}

export function incidentBody(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    typeCode: 'FIRE',
    priorityCode: 'HIGH',
    description: 'Incidente de prueba (simulación)',
    location: { latitude: 19.4326, longitude: -99.1332 },
    ...overrides,
  };
}
