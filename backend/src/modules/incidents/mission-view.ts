// La misión vista desde el reloj (WatchMission, RNF-11): la usan GET /me/mission y
// los eventos mission.* (E7). Vive en incidents, que es dueño de los datos del
// incidente, para que dispatch e incidents la compartan sin dependencias circulares.
import type { Queryable } from '../../platform/db.ts';
import type { WatchMission } from '../../../../shared/contracts/dispatch.ts';
import { findSupportRequests } from '../support/index.ts';

export interface MissionTarget {
  brigadistId: string;
  mission: WatchMission;
}

interface MissionRow {
  brigadistId: string;
  assignmentId: string;
  incidentId: string;
  assignedAt: Date;
  folio: string;
  typeCode: string;
  priorityCode: WatchMission['priorityCode'];
  description: string;
  latitude: number;
  longitude: number;
  reference: string | null;
  stage: WatchMission['stage'];
  stageChangedAt: Date;
  version: number;
}

const MISSION_SELECT = `
  SELECT a.brigadist_id AS "brigadistId", a.id AS "assignmentId", a.incident_id AS "incidentId",
         a.assigned_at AS "assignedAt", i.folio, i.type_code AS "typeCode", i.priority_code AS "priorityCode",
         i.description, i.latitude, i.longitude, i.location_reference AS reference, i.stage,
         i.stage_changed_at AS "stageChangedAt", i.version
    FROM assignments a JOIN incidents i ON i.id = a.incident_id
   WHERE a.status = 'ACTIVE'`;

/** Misión activa de un brigadista, o null. */
export async function findActiveMission(db: Queryable, brigadistId: string): Promise<WatchMission | null> {
  const { rows } = await db.query<MissionRow>(`${MISSION_SELECT} AND a.brigadist_id = $1`, [brigadistId]);
  return rows[0] ? toMission(db, rows[0]) : null;
}

/** Brigadista con asignación activa en el incidente y su misión, o null. */
export async function findMissionTarget(db: Queryable, incidentId: string): Promise<MissionTarget | null> {
  const { rows } = await db.query<MissionRow>(`${MISSION_SELECT} AND a.incident_id = $1`, [incidentId]);
  const row = rows[0];
  return row ? { brigadistId: row.brigadistId, mission: await toMission(db, row) } : null;
}

async function toMission(db: Queryable, row: MissionRow): Promise<WatchMission> {
  return {
    assignmentId: row.assignmentId,
    incidentId: row.incidentId,
    folio: row.folio,
    typeCode: row.typeCode,
    priorityCode: row.priorityCode,
    description: row.description,
    location: { latitude: row.latitude, longitude: row.longitude, reference: row.reference },
    stage: row.stage,
    stageChangedAt: row.stageChangedAt.toISOString(),
    version: row.version,
    assignedAt: row.assignedAt.toISOString(),
    // El reloj ve sus solicitudes de apoyo con su propio nombre.
    supportRequests: await findSupportRequests(db, { incidentId: row.incidentId }, { includeNames: true }),
  };
}
