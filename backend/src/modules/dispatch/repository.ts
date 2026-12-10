// SQL de asignaciones (E5 §3.7).
import type { Queryable } from '../../platform/db.ts';
import type { AssignmentStatus } from '../../../../shared/contracts/incidents.ts';
import type { RejectionReason } from '../../../../shared/contracts/common.ts';

export interface AssignmentRow {
  id: string;
  brigadistId: string;
  status: AssignmentStatus;
}

/** La asignación más reciente del incidente (activa o terminada). Se llama con el incidente bloqueado. */
export async function findLatestAssignment(db: Queryable, incidentId: string): Promise<AssignmentRow | undefined> {
  const { rows } = await db.query<AssignmentRow>(
    `SELECT id, brigadist_id AS "brigadistId", status FROM assignments
      WHERE incident_id = $1 ORDER BY assigned_at DESC, id DESC LIMIT 1`,
    [incidentId],
  );
  return rows[0];
}

export async function insertAssignment(
  db: Queryable,
  assignment: { incidentId: string; brigadistId: string; assignedBy: string },
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO assignments (incident_id, brigadist_id, assigned_by) VALUES ($1, $2, $3) RETURNING id`,
    [assignment.incidentId, assignment.brigadistId, assignment.assignedBy],
  );
  return rows[0]!.id;
}

export async function markAccepted(db: Queryable, assignmentId: string): Promise<void> {
  await db.query(`UPDATE assignments SET accepted_at = now() WHERE id = $1`, [assignmentId]);
}

export async function endAssignment(
  db: Queryable,
  assignmentId: string,
  status: Exclude<AssignmentStatus, 'ACTIVE'>,
  rejectionReason: RejectionReason | null = null,
): Promise<void> {
  await db.query(`UPDATE assignments SET status = $2, ended_at = now(), rejection_reason = $3 WHERE id = $1`, [
    assignmentId,
    status,
    rejectionReason,
  ]);
}
