// SQL del módulo incidents (E5 §3.6, §5, §7; ADR-006).
import type { Queryable } from '../../platform/db.ts';
import type { PriorityCode, Stage } from '../../../../shared/contracts/common.ts';
import type {
  Assignment,
  IncidentCreate,
  IncidentDetail,
  IncidentScope,
  IncidentSummary,
} from '../../../../shared/contracts/incidents.ts';
import { brigadistRef, findBrigadists } from '../personnel/index.ts';
import type { Audience } from '../personnel/index.ts';
import { computeTimings } from '../metrics/index.ts';
import { findSupportRequests } from '../support/index.ts';

// ── Resumen (lista y detalle) ──────────────────────────────────────────────

interface SummaryRow {
  id: string;
  folio: string;
  typeCode: string;
  priorityCode: PriorityCode;
  stage: Stage;
  stageChangedAt: Date;
  latitude: number;
  longitude: number;
  locationReference: string | null;
  createdAt: Date;
  version: number;
  priorityRank: number;
  /** created_at como texto de PostgreSQL: conserva los microsegundos para el cursor. */
  createdAtKey: string;
  assignedId: string | null;
  assignedCallSign: string | null;
  assignedName: string | null;
  pendingSupportCount: number;
}

const SUMMARY_SELECT = `
  SELECT i.id, i.folio, i.type_code AS "typeCode", i.priority_code AS "priorityCode", i.stage,
         i.stage_changed_at AS "stageChangedAt", i.latitude, i.longitude,
         i.location_reference AS "locationReference", i.created_at AS "createdAt", i.version,
         p.rank AS "priorityRank", i.created_at::text AS "createdAtKey",
         a.brigadist_id AS "assignedId", ab.call_sign AS "assignedCallSign", au.display_name AS "assignedName",
         (SELECT count(*)::int FROM support_requests s
           WHERE s.incident_id = i.id AND s.status = 'PENDING') AS "pendingSupportCount"
    FROM incidents i
    JOIN priority_levels p ON p.code = i.priority_code
    LEFT JOIN assignments a ON a.incident_id = i.id AND a.status = 'ACTIVE'
    LEFT JOIN brigadists ab ON ab.user_id = a.brigadist_id
    LEFT JOIN users au ON au.id = a.brigadist_id`;

function toSummary(row: SummaryRow, audience: Audience): IncidentSummary {
  return {
    id: row.id,
    folio: row.folio,
    typeCode: row.typeCode,
    priorityCode: row.priorityCode,
    stage: row.stage,
    stageChangedAt: row.stageChangedAt.toISOString(),
    location: { latitude: row.latitude, longitude: row.longitude, reference: row.locationReference },
    createdAt: row.createdAt.toISOString(),
    version: row.version,
    assignedBrigadist:
      row.assignedId && row.assignedCallSign
        ? brigadistRef({ id: row.assignedId, callSign: row.assignedCallSign, displayName: row.assignedName ?? '' }, audience)
        : null,
    pendingSupportCount: row.pendingSupportCount,
  };
}

// ── Lista paginada (GET /incidents) ────────────────────────────────────────

/** Posición en el orden prioridad (desc), antigüedad (asc), id (asc). */
export interface ListPosition {
  rank: number;
  createdAt: string;
  id: string;
}

export interface ListFilter {
  scope: IncidentScope;
  stage?: Stage;
  priority?: PriorityCode;
  /** Sin límite: todos (foto inicial). */
  limit?: number;
  after?: ListPosition;
}

const SCOPE_CONDITION: Record<IncidentScope, string | undefined> = {
  active: `i.stage NOT IN ('CLOSED', 'CANCELLED')`,
  closed: `i.stage = 'CLOSED'`,
  cancelled: `i.stage = 'CANCELLED'`,
  all: undefined,
};

export async function listIncidents(
  db: Queryable,
  filter: ListFilter,
  audience: Audience,
): Promise<{ items: IncidentSummary[]; last?: ListPosition; hasMore: boolean }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const scope = SCOPE_CONDITION[filter.scope];
  if (scope) conditions.push(scope);
  if (filter.stage) conditions.push(`i.stage = $${params.push(filter.stage)}`);
  if (filter.priority) conditions.push(`i.priority_code = $${params.push(filter.priority)}`);
  if (filter.after) {
    const rank = `$${params.push(filter.after.rank)}`;
    const createdAt = `$${params.push(filter.after.createdAt)}::timestamptz`;
    const id = `$${params.push(filter.after.id)}::uuid`;
    conditions.push(`(p.rank < ${rank} OR (p.rank = ${rank} AND (i.created_at, i.id) > (${createdAt}, ${id})))`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  // Se pide uno más para saber si hay otra página.
  const limit = filter.limit === undefined ? '' : `LIMIT $${params.push(filter.limit + 1)}`;

  const { rows } = await db.query<SummaryRow>(
    `${SUMMARY_SELECT} ${where} ORDER BY p.rank DESC, i.created_at ASC, i.id ASC ${limit}`,
    params,
  );
  const hasMore = filter.limit !== undefined && rows.length > filter.limit;
  const page = filter.limit === undefined ? rows : rows.slice(0, filter.limit);
  const lastRow = page.at(-1);
  return {
    items: page.map((row) => toSummary(row, audience)),
    last: lastRow && { rank: lastRow.priorityRank, createdAt: lastRow.createdAtKey, id: lastRow.id },
    hasMore,
  };
}

// ── Detalle (GET /incidents/{id}) ──────────────────────────────────────────

export async function findIncidentDetail(db: Queryable, incidentId: string, audience: Audience): Promise<IncidentDetail | undefined> {
  const { rows } = await db.query<SummaryRow & { description: string; createdById: string; createdByName: string }>(
    `SELECT s.*, i.description, i.created_by AS "createdById", cu.display_name AS "createdByName"
       FROM (${SUMMARY_SELECT} WHERE i.id = $1) s
       JOIN incidents i ON i.id = s.id
       JOIN users cu ON cu.id = i.created_by`,
    [incidentId],
  );
  const row = rows[0];
  if (!row) return undefined;

  // En secuencia: dentro de una transacción `db` es una sola conexión, y pg no admite
  // consultas simultáneas sobre la misma conexión (obsoleto en pg 8, error en pg 9).
  const assignment = await findLatestAssignment(db, incidentId, audience);
  const timings = await computeTimings(db, incidentId, row.createdAt);
  const supportRequests = await findSupportRequests(db, { incidentId }, audience);
  return {
    ...toSummary(row, audience),
    description: row.description,
    createdBy: { id: row.createdById, displayName: row.createdByName },
    assignment,
    timings,
    supportRequests,
  };
}

/** La asignación más reciente: la activa o, si no hay, la última que terminó (con su motivo). */
async function findLatestAssignment(db: Queryable, incidentId: string, audience: Audience): Promise<Assignment | null> {
  const { rows } = await db.query<{
    id: string;
    brigadistId: string;
    status: Assignment['status'];
    assignedAt: Date;
    acceptedAt: Date | null;
    endedAt: Date | null;
    rejectionReason: Assignment['rejectionReason'];
  }>(
    `SELECT id, brigadist_id AS "brigadistId", status, assigned_at AS "assignedAt", accepted_at AS "acceptedAt",
            ended_at AS "endedAt", rejection_reason AS "rejectionReason"
       FROM assignments WHERE incident_id = $1
      ORDER BY assigned_at DESC, id DESC LIMIT 1`,
    [incidentId],
  );
  const row = rows[0];
  if (!row) return null;
  const brigadist = (await findBrigadists(db, [row.brigadistId], audience)).get(row.brigadistId)!;
  return {
    id: row.id,
    brigadist,
    status: row.status,
    assignedAt: row.assignedAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
  };
}

// ── Escritura ──────────────────────────────────────────────────────────────

export async function incidentTypeExists(db: Queryable, code: string): Promise<boolean> {
  const { rowCount } = await db.query('SELECT 1 FROM incident_types WHERE code = $1', [code]);
  return rowCount === 1;
}

/** Inserta si el id es nuevo. Devuelve false si ya existía (reintento, D-01). */
export async function insertIncidentIfNew(db: Queryable, incident: IncidentCreate, createdBy: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `INSERT INTO incidents (id, type_code, priority_code, description, latitude, longitude, location_reference, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO NOTHING`,
    [
      incident.id, incident.typeCode, incident.priorityCode, incident.description,
      incident.location.latitude, incident.location.longitude, incident.location.reference ?? null, createdBy,
    ],
  );
  return rowCount === 1;
}

export interface IncidentCore {
  id: string;
  typeCode: string;
  priorityCode: PriorityCode;
  description: string;
  latitude: number;
  longitude: number;
  locationReference: string | null;
  stage: Stage;
  version: number;
}

const CORE_COLUMNS = `id, type_code AS "typeCode", priority_code AS "priorityCode", description, latitude, longitude,
  location_reference AS "locationReference", stage, version`;

export async function lockIncident(db: Queryable, incidentId: string): Promise<IncidentCore | undefined> {
  const { rows } = await db.query<IncidentCore>(`SELECT ${CORE_COLUMNS} FROM incidents WHERE id = $1 FOR UPDATE`, [incidentId]);
  return rows[0];
}

/**
 * Valores con los que se registró el incidente: si se editó después, el primer
 * INCIDENT_UPDATED de cada campo guarda el valor original en `old`.
 */
export async function findRegisteredValues(
  db: Queryable,
  incidentId: string,
): Promise<IncidentCore | undefined> {
  const { rows } = await db.query<IncidentCore>(`SELECT ${CORE_COLUMNS} FROM incidents WHERE id = $1`, [incidentId]);
  const current = rows[0];
  if (!current) return undefined;
  // Cada edición guarda sus cambios en details.changes; el primer `old` de cada campo es el original.
  const { rows: firstEdits } = await db.query<{ field: string; old: string }>(
    `SELECT DISTINCT ON (c->>'field') c->>'field' AS field, c->>'old' AS old
       FROM incident_events e, jsonb_array_elements(e.details->'changes') c
      WHERE e.incident_id = $1 AND e.event_type = 'INCIDENT_UPDATED'
      ORDER BY c->>'field', e.id`,
    [incidentId],
  );
  const original = { ...current };
  for (const edit of firstEdits) {
    if (edit.field === 'description') original.description = edit.old;
    if (edit.field === 'priorityCode') original.priorityCode = edit.old as PriorityCode;
  }
  return original;
}

export async function updateIncidentFields(
  db: Queryable,
  incidentId: string,
  fields: { description: string; priorityCode: PriorityCode },
): Promise<number> {
  const { rows } = await db.query<{ version: number }>(
    `UPDATE incidents SET description = $2, priority_code = $3, version = version + 1 WHERE id = $1 RETURNING version`,
    [incidentId, fields.description, fields.priorityCode],
  );
  return rows[0]!.version;
}

export async function brigadistHasAssignment(db: Queryable, incidentId: string, brigadistId: string): Promise<boolean> {
  const { rowCount } = await db.query('SELECT 1 FROM assignments WHERE incident_id = $1 AND brigadist_id = $2 LIMIT 1', [
    incidentId,
    brigadistId,
  ]);
  return (rowCount ?? 0) > 0;
}

export async function incidentExists(db: Queryable, incidentId: string): Promise<boolean> {
  const { rowCount } = await db.query('SELECT 1 FROM incidents WHERE id = $1', [incidentId]);
  return rowCount === 1;
}

/**
 * Sube la versión sin cambiar la etapa: un cambio que altera el resumen del incidente,
 * como `pendingSupportCount` (ADR-010: la versión sube en cada cambio). Devuelve la nueva.
 */
export async function bumpIncidentVersion(db: Queryable, incidentId: string): Promise<number> {
  const { rows } = await db.query<{ version: number }>('UPDATE incidents SET version = version + 1 WHERE id = $1 RETURNING version', [
    incidentId,
  ]);
  return rows[0]!.version;
}

/** Cambia la etapa (siempre con el incidente ya bloqueado). Devuelve la versión nueva. */
export async function setIncidentStage(db: Queryable, incidentId: string, stage: Stage): Promise<number> {
  const { rows } = await db.query<{ version: number }>(
    `UPDATE incidents SET stage = $2, stage_changed_at = now(), version = version + 1 WHERE id = $1 RETURNING version`,
    [incidentId, stage],
  );
  return rows[0]!.version;
}

/** Resumen de un incidente (el que llevan la lista y los eventos de tiempo real). */
export async function findIncidentSummary(db: Queryable, incidentId: string, audience: Audience): Promise<IncidentSummary | undefined> {
  const { rows } = await db.query<SummaryRow>(`${SUMMARY_SELECT} WHERE i.id = $1`, [incidentId]);
  return rows[0] && toSummary(rows[0], audience);
}
