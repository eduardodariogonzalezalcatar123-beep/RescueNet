// SQL del módulo auth: users, sessions, pairing_requests (E5 §3.1, §3.3, §3.4; ADR-006).
import type { DbClient, Queryable } from '../../platform/db.ts';
import type { DeviceType, Role } from '../../../../shared/contracts/common.ts';
import type { PairingDeviceType } from '../../../../shared/contracts/auth.ts';

export interface SessionRow {
  sessionId: string;
  role: Role;
  deviceType: DeviceType;
  lastUsedAt: Date;
  userId: string | null;
  displayName: string | null;
  userActive: boolean | null;
  callSign: string | null;
}

export async function findActiveSessionByTokenHash(db: Queryable, tokenHash: string): Promise<SessionRow | undefined> {
  const { rows } = await db.query<SessionRow>(
    `SELECT s.id AS "sessionId", s.role, s.device_type AS "deviceType", s.last_used_at AS "lastUsedAt",
            u.id AS "userId", u.display_name AS "displayName", u.active AS "userActive",
            b.call_sign AS "callSign"
       FROM sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN brigadists b ON b.user_id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL`,
    [tokenHash],
  );
  return rows[0];
}

export async function findSessionRowById(db: Queryable, sessionId: string): Promise<SessionRow | undefined> {
  const { rows } = await db.query<SessionRow>(
    `SELECT s.id AS "sessionId", s.role, s.device_type AS "deviceType", s.last_used_at AS "lastUsedAt",
            u.id AS "userId", u.display_name AS "displayName", u.active AS "userActive",
            b.call_sign AS "callSign"
       FROM sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN brigadists b ON b.user_id = s.user_id
      WHERE s.id = $1`,
    [sessionId],
  );
  return rows[0];
}

/** Solo escribe si pasó más de un minuto desde el último uso registrado (H2-H). */
export async function touchSession(db: Queryable, sessionId: string): Promise<void> {
  await db.query(
    `UPDATE sessions SET last_used_at = now() WHERE id = $1 AND last_used_at < now() - interval '1 minute'`,
    [sessionId],
  );
}

export async function insertSession(
  db: Queryable,
  session: { tokenHash: string; userId: string | null; role: Role; deviceType: DeviceType },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO sessions (token_hash, user_id, role, device_type) VALUES ($1, $2, $3, $4) RETURNING id`,
    [session.tokenHash, session.userId, session.role, session.deviceType],
  );
  return rows[0]!.id;
}

export async function revokeSession(db: Queryable, sessionId: string): Promise<void> {
  await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [sessionId]);
}

/** Cierra las sesiones de reloj activas de un brigadista (H5-E1). Devuelve sus ids. */
export async function revokeWatchSessionsOf(db: Queryable, brigadistId: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE sessions SET revoked_at = now()
      WHERE user_id = $1 AND device_type = 'WATCH' AND revoked_at IS NULL
      RETURNING id`,
    [brigadistId],
  );
  return rows.map((row) => row.id);
}

export interface LoginCandidate {
  id: string;
  displayName: string;
  role: Role;
  passwordHash: string | null;
  active: boolean;
}

export async function findUserByUsername(db: Queryable, username: string): Promise<LoginCandidate | undefined> {
  const { rows } = await db.query<LoginCandidate>(
    `SELECT id, display_name AS "displayName", role, password_hash AS "passwordHash", active
       FROM users WHERE lower(username) = lower($1)`,
    [username],
  );
  return rows[0];
}

export interface BrigadistIdentity {
  id: string;
  callSign: string;
  displayName: string;
}

export async function findActiveBrigadist(db: Queryable, brigadistId: string): Promise<BrigadistIdentity | undefined> {
  const { rows } = await db.query<BrigadistIdentity>(
    `SELECT b.user_id AS id, b.call_sign AS "callSign", u.display_name AS "displayName"
       FROM brigadists b JOIN users u ON u.id = b.user_id
      WHERE b.user_id = $1 AND u.active`,
    [brigadistId],
  );
  return rows[0];
}

/** Marca como EXPIRED los pendientes caducados: libera sus códigos para reutilizarlos. */
export async function expireStalePairings(db: Queryable): Promise<void> {
  await db.query(`UPDATE pairing_requests SET status = 'EXPIRED' WHERE status = 'PENDING' AND expires_at <= now()`);
}

export async function insertPairing(
  db: Queryable,
  pairing: { codeHash: string; pollSecretHash: string; deviceType: PairingDeviceType; ttlSeconds: number },
): Promise<{ id: string; expiresAt: Date }> {
  const { rows } = await db.query<{ id: string; expiresAt: Date }>(
    `INSERT INTO pairing_requests (code_hash, poll_secret_hash, device_type, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))
     RETURNING id, expires_at AS "expiresAt"`,
    [pairing.codeHash, pairing.pollSecretHash, pairing.deviceType, pairing.ttlSeconds],
  );
  return rows[0]!;
}

export interface PairingRow {
  id: string;
  pollSecretHash: string;
  deviceType: PairingDeviceType;
  status: 'PENDING' | 'APPROVED' | 'CONSUMED' | 'EXPIRED';
  brigadistId: string | null;
  expiresAt: Date;
  expired: boolean;
}

const PAIRING_COLUMNS = `id, poll_secret_hash AS "pollSecretHash", device_type AS "deviceType", status,
  brigadist_id AS "brigadistId", expires_at AS "expiresAt", expires_at <= now() AS expired`;

export async function lockPairingById(db: DbClient, pairingId: string): Promise<PairingRow | undefined> {
  const { rows } = await db.query<PairingRow>(`SELECT ${PAIRING_COLUMNS} FROM pairing_requests WHERE id = $1 FOR UPDATE`, [
    pairingId,
  ]);
  return rows[0];
}

export async function lockPendingPairingByCodeHash(db: DbClient, codeHash: string): Promise<PairingRow | undefined> {
  const { rows } = await db.query<PairingRow>(
    `SELECT ${PAIRING_COLUMNS} FROM pairing_requests
      WHERE code_hash = $1 AND status = 'PENDING' AND expires_at > now()
      FOR UPDATE`,
    [codeHash],
  );
  return rows[0];
}

export async function markPairingExpired(db: DbClient, pairingId: string): Promise<void> {
  await db.query(`UPDATE pairing_requests SET status = 'EXPIRED' WHERE id = $1`, [pairingId]);
}

export async function markPairingApproved(
  db: DbClient,
  pairingId: string,
  approvedBy: string,
  brigadistId: string | null,
): Promise<void> {
  await db.query(
    `UPDATE pairing_requests SET status = 'APPROVED', approved_by = $2, brigadist_id = $3 WHERE id = $1`,
    [pairingId, approvedBy, brigadistId],
  );
}

export async function markPairingConsumed(db: DbClient, pairingId: string, sessionId: string): Promise<void> {
  await db.query(`UPDATE pairing_requests SET status = 'CONSUMED', session_id = $2 WHERE id = $1`, [pairingId, sessionId]);
}
