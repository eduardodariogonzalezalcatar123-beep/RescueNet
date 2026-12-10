// Lectura de brigadistas en el formato del contrato (Brigadist, BrigadistRef).
// La usan incidents (detalle) y, desde H2.4, personnel y dispatch.
import type { Queryable } from '../../platform/db.ts';
import type { BrigadistRef } from '../../../../shared/contracts/auth.ts';
import type { Availability, Brigadist } from '../../../../shared/contracts/personnel.ts';
import type { LocationSource } from '../../../../shared/contracts/location.ts';

/**
 * Segundos sin ubicación tras los que un brigadista se muestra "sin conexión" (E1 §5).
 * 150 s: dos veces y media el envío del reloj estando disponible (60 s), para que un
 * punto perdido no lo marque desconectado (H5.6; antes 60 s, aprobado en H2.3).
 */
export const OFFLINE_AFTER_SECONDS = 150;

/** Quién mira: la TV no recibe `displayName` de los brigadistas (R-05, RNF-09). */
export interface Audience {
  includeNames: boolean;
}

export function brigadistRef(
  row: { id: string; callSign: string; displayName: string },
  audience: Audience,
): BrigadistRef {
  return audience.includeNames ? { id: row.id, callSign: row.callSign, displayName: row.displayName } : { id: row.id, callSign: row.callSign };
}

interface BrigadistRow {
  id: string;
  callSign: string;
  displayName: string;
  availability: Availability;
  availabilityChangedAt: Date;
  version: number;
  lastLatitude: number | null;
  lastLongitude: number | null;
  lastAccuracyM: number | null;
  lastLocationSource: LocationSource | null;
  lastLocationAt: Date | null;
  online: boolean;
  activeIncidentId: string | null;
}

export async function findBrigadists(db: Queryable, ids: readonly string[], audience: Audience): Promise<Map<string, Brigadist>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query<BrigadistRow>(
    `SELECT b.user_id AS id, b.call_sign AS "callSign", u.display_name AS "displayName",
            b.availability, b.availability_changed_at AS "availabilityChangedAt", b.version,
            b.last_latitude AS "lastLatitude", b.last_longitude AS "lastLongitude",
            b.last_accuracy_m AS "lastAccuracyM", b.last_location_source AS "lastLocationSource",
            b.last_location_at AS "lastLocationAt",
            coalesce(b.last_location_at > now() - make_interval(secs => $2), false) AS online,
            a.incident_id AS "activeIncidentId"
       FROM brigadists b
       JOIN users u ON u.id = b.user_id
       LEFT JOIN assignments a ON a.brigadist_id = b.user_id AND a.status = 'ACTIVE'
      WHERE b.user_id = ANY($1::uuid[])`,
    [ids, OFFLINE_AFTER_SECONDS],
  );
  return new Map(rows.map((row) => [row.id, toBrigadist(row, audience)]));
}

function toBrigadist(row: BrigadistRow, audience: Audience): Brigadist {
  return {
    ...brigadistRef(row, audience),
    availability: row.availability,
    availabilityChangedAt: row.availabilityChangedAt.toISOString(),
    version: row.version,
    lastLocation:
      row.lastLatitude !== null && row.lastLongitude !== null && row.lastLocationSource && row.lastLocationAt
        ? {
            latitude: row.lastLatitude,
            longitude: row.lastLongitude,
            accuracyM: row.lastAccuracyM,
            source: row.lastLocationSource,
            receivedAt: row.lastLocationAt.toISOString(),
          }
        : null,
    online: row.online,
    activeIncidentId: row.activeIncidentId,
  };
}
