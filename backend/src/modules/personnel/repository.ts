// SQL de escritura y bloqueo de brigadistas (E5 §3.2, ADR-010).
import type { Queryable } from '../../platform/db.ts';
import type { Availability } from '../../../../shared/contracts/personnel.ts';

export interface LockedBrigadist {
  id: string;
  callSign: string;
  availability: Availability;
  version: number;
  lastRecordedAt: Date | null;
}

/** Bloquea la fila del brigadista (después del incidente, si lo hay: ADR-010). Solo usuarios activos. */
export async function lockBrigadist(db: Queryable, brigadistId: string): Promise<LockedBrigadist | undefined> {
  const { rows } = await db.query<LockedBrigadist>(
    `SELECT b.user_id AS id, b.call_sign AS "callSign", b.availability, b.version,
            b.last_location_recorded_at AS "lastRecordedAt"
       FROM brigadists b JOIN users u ON u.id = b.user_id
      WHERE b.user_id = $1 AND u.active
        FOR UPDATE OF b`,
    [brigadistId],
  );
  return rows[0];
}

export async function setAvailability(db: Queryable, brigadistId: string, availability: Availability): Promise<void> {
  await db.query(
    `UPDATE brigadists SET availability = $2, availability_changed_at = now(), version = version + 1 WHERE user_id = $1`,
    [brigadistId, availability],
  );
}

export async function listBrigadistIds(db: Queryable, availability: Availability | undefined): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT b.user_id AS id FROM brigadists b JOIN users u ON u.id = b.user_id
      WHERE u.active AND ($1::text IS NULL OR b.availability = $1)
      ORDER BY b.call_sign`,
    [availability ?? null],
  );
  return rows.map((row) => row.id);
}
