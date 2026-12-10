// Escritura de solicitudes de apoyo (E5 §3.7). Las lecturas en formato del contrato están en view.ts.
import type { Queryable } from '../../platform/db.ts';
import type { SupportType } from '../../../../shared/contracts/common.ts';

export interface ActiveAssignment {
  id: string;
  brigadistId: string;
}

/** La asignación activa del incidente, si hay (una como máximo, V-02). */
export async function findActiveAssignment(db: Queryable, incidentId: string): Promise<ActiveAssignment | undefined> {
  const { rows } = await db.query<ActiveAssignment>(
    `SELECT id, brigadist_id AS "brigadistId" FROM assignments WHERE incident_id = $1 AND status = 'ACTIVE'`,
    [incidentId],
  );
  return rows[0];
}

export async function findPendingOfType(db: Queryable, incidentId: string, supportType: SupportType): Promise<string | undefined> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM support_requests WHERE incident_id = $1 AND support_type = $2 AND status = 'PENDING'`,
    [incidentId, supportType],
  );
  return rows[0]?.id;
}

/** Inserta la solicitud con la última ubicación conocida del brigadista (o sin ubicación). */
export async function insertSupportRequest(
  db: Queryable,
  request: { incidentId: string; assignmentId: string; brigadistId: string; supportType: SupportType },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO support_requests (incident_id, assignment_id, brigadist_id, support_type, latitude, longitude)
     SELECT $1, $2, $3, $4, b.last_latitude, b.last_longitude FROM brigadists b WHERE b.user_id = $3
     RETURNING id`,
    [request.incidentId, request.assignmentId, request.brigadistId, request.supportType],
  );
  return rows[0]!.id;
}

export interface SupportCore {
  id: string;
  incidentId: string;
  status: 'PENDING' | 'RESOLVED';
}

export async function findSupportCore(db: Queryable, supportRequestId: string): Promise<SupportCore | undefined> {
  const { rows } = await db.query<SupportCore>(
    `SELECT id, incident_id AS "incidentId", status FROM support_requests WHERE id = $1`,
    [supportRequestId],
  );
  return rows[0];
}

export async function markResolved(db: Queryable, supportRequestId: string, resolvedBy: string, note: string | undefined): Promise<void> {
  await db.query(
    `UPDATE support_requests SET status = 'RESOLVED', resolved_at = now(), resolved_by = $2, resolution_note = $3 WHERE id = $1`,
    [supportRequestId, resolvedBy, note ?? null],
  );
}
