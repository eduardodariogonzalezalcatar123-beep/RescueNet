// Bitácora de solo agregar (E5 §3.8, RF-60/61). Único punto de escritura en incident_events:
// valida `details` con el esquema de su tipo antes de guardarlo.
import type { Queryable } from '../../platform/db.ts';
import { EventDetailsByType } from '../../../../shared/contracts/incidents.ts';
import type { EventType, IncidentEvent } from '../../../../shared/contracts/incidents.ts';
import type { Stage } from '../../../../shared/contracts/common.ts';
import type { Principal } from '../../../../shared/contracts/auth.ts';

export interface EventActor {
  role: 'ADMIN' | 'BRIGADIST' | 'SYSTEM';
  userId: string | null;
  deviceType: 'PHONE' | 'WATCH' | null;
}

/** Actor de la bitácora a partir de la sesión. La TV es de solo lectura y nunca actúa. */
export function actorOf(principal: Principal): EventActor {
  if (principal.role === 'DISPLAY' || !principal.user) {
    throw new Error('Una sesión DISPLAY no puede escribir en la bitácora');
  }
  return {
    role: principal.role,
    userId: principal.user.id,
    deviceType: principal.deviceType === 'TV' ? null : principal.deviceType,
  };
}

export interface NewEvent<T extends EventType = EventType> {
  incidentId: string;
  eventType: T;
  actor: EventActor;
  /** Versión del incidente después del cambio (ADR-010). */
  incidentVersion: number;
  details: Record<string, unknown>;
  fromStage?: Stage;
  toStage?: Stage;
  assignmentId?: string;
  supportRequestId?: string;
}

export async function appendEvent(db: Queryable, event: NewEvent): Promise<IncidentEvent> {
  const details = EventDetailsByType[event.eventType].parse(event.details);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO incident_events (incident_id, event_type, from_stage, to_stage, actor_user_id, actor_role,
                                  device_type, assignment_id, support_request_id, incident_version, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      event.incidentId, event.eventType, event.fromStage ?? null, event.toStage ?? null, event.actor.userId,
      event.actor.role, event.actor.deviceType, event.assignmentId ?? null, event.supportRequestId ?? null,
      event.incidentVersion, details,
    ],
  );
  return (await findEvents(db, 'e.id = $1', [rows[0]!.id]))[0]!;
}

export function listIncidentEvents(db: Queryable, incidentId: string): Promise<IncidentEvent[]> {
  return findEvents(db, 'e.incident_id = $1', [incidentId]);
}

/** Nota con el id que generó el cliente (P-02), en cualquier incidente. */
export async function findNoteById(db: Queryable, noteId: string): Promise<IncidentEvent | undefined> {
  return (await findEvents(db, `e.event_type = 'NOTE_ADDED' AND e.details->>'noteId' = $1`, [noteId]))[0];
}

interface EventRow {
  id: string;
  incidentId: string;
  occurredAt: Date;
  eventType: EventType;
  fromStage: Stage | null;
  toStage: Stage | null;
  actorRole: EventActor['role'];
  actorUserId: string | null;
  actorDisplayName: string | null;
  deviceType: EventActor['deviceType'];
  incidentVersion: number;
  details: Record<string, unknown> | null;
}

async function findEvents(db: Queryable, where: string, params: unknown[]): Promise<IncidentEvent[]> {
  const { rows } = await db.query<EventRow>(
    `SELECT e.id, e.incident_id AS "incidentId", e.occurred_at AS "occurredAt", e.event_type AS "eventType",
            e.from_stage AS "fromStage", e.to_stage AS "toStage", e.actor_role AS "actorRole",
            e.actor_user_id AS "actorUserId", u.display_name AS "actorDisplayName", e.device_type AS "deviceType",
            e.incident_version AS "incidentVersion", e.details
       FROM incident_events e
       LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE ${where}
      ORDER BY e.id`,
    params,
  );
  return rows.map((row) => ({
    id: Number(row.id),
    incidentId: row.incidentId,
    occurredAt: row.occurredAt.toISOString(),
    eventType: row.eventType,
    fromStage: row.fromStage,
    toStage: row.toStage,
    actor: { role: row.actorRole, userId: row.actorUserId, displayName: row.actorDisplayName, deviceType: row.deviceType },
    incidentVersion: row.incidentVersion,
    details: row.details ?? {},
  }));
}
