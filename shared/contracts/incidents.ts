// Incidentes y bitácora (docs/api/openapi.yaml: Incident*, Assignment, Timings, IncidentEvent).
import { z } from 'zod';
import { BrigadistRef } from './auth.ts';
import { DeviceType, PriorityCode, RejectionReason, Stage, SupportType, Timestamp, Uuid } from './common.ts';
import { GeoPoint } from './geo.ts';
import { Brigadist } from './personnel.ts';
import { SupportRequest } from './support.ts';

/** Catálogo ampliable (tabla incident_types); los valores iniciales son los de V-11. */
export const IncidentTypeCode = z.string().min(1).max(32);

const Description = z.string().trim().min(1).max(500);

export const IncidentCreate = z.strictObject({
  /** Lo genera el cliente al abrir el formulario (D-01). */
  id: Uuid,
  typeCode: IncidentTypeCode,
  priorityCode: PriorityCode,
  description: Description,
  location: GeoPoint.extend({ reference: z.string().trim().max(200).optional() }).strict(),
});
export type IncidentCreate = z.infer<typeof IncidentCreate>;

export const IncidentUpdate = z
  .strictObject({
    description: Description.optional(),
    priorityCode: PriorityCode.optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .refine((body) => body.description !== undefined || body.priorityCode !== undefined, {
    message: 'Indica description o priorityCode',
  });
export type IncidentUpdate = z.infer<typeof IncidentUpdate>;

export const IncidentScope = z.enum(['active', 'closed', 'cancelled', 'all']);
export type IncidentScope = z.infer<typeof IncidentScope>;

/** Parámetros de GET /incidents. */
export const IncidentListQuery = z.strictObject({
  scope: IncidentScope.default('active'),
  stage: Stage.optional(),
  priority: PriorityCode.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(512).optional(),
});
export type IncidentListQuery = z.infer<typeof IncidentListQuery>;

export const IncidentSummary = z.object({
  id: Uuid,
  folio: z.string(),
  typeCode: IncidentTypeCode,
  priorityCode: PriorityCode,
  stage: Stage,
  stageChangedAt: Timestamp,
  location: GeoPoint.extend({ reference: z.string().nullable().optional() }),
  createdAt: Timestamp,
  version: z.number().int().min(1),
  assignedBrigadist: BrigadistRef.nullable(),
  pendingSupportCount: z.number().int().min(0),
});
export type IncidentSummary = z.infer<typeof IncidentSummary>;

export const IncidentPage = z.object({
  items: z.array(IncidentSummary),
  nextCursor: z.string().nullable().optional(),
  serverTime: Timestamp,
});
export type IncidentPage = z.infer<typeof IncidentPage>;

export const AssignmentStatus = z.enum(['ACTIVE', 'REJECTED', 'CANCELLED', 'COMPLETED']);
export type AssignmentStatus = z.infer<typeof AssignmentStatus>;

export const Assignment = z.object({
  id: Uuid,
  brigadist: Brigadist,
  status: AssignmentStatus,
  assignedAt: Timestamp,
  acceptedAt: Timestamp.nullable().optional(),
  endedAt: Timestamp.nullable().optional(),
  rejectionReason: RejectionReason.nullable().optional(),
});
export type Assignment = z.infer<typeof Assignment>;

/** Duraciones en segundos desde la bitácora (E5 §5); null si el hito final no ocurrió. */
export const Timings = z.object({
  assignmentSeconds: z.number().int().nullable(),
  responseSeconds: z.number().int().nullable(),
  travelSeconds: z.number().int().nullable(),
  onSiteSeconds: z.number().int().nullable(),
  totalSeconds: z.number().int().nullable(),
  /** Primera entrada en cada etapa alcanzada. */
  stageEnteredAt: z.partialRecord(Stage, Timestamp),
});
export type Timings = z.infer<typeof Timings>;

export const IncidentDetail = IncidentSummary.extend({
  description: z.string(),
  createdBy: z.object({ id: Uuid, displayName: z.string() }),
  assignment: Assignment.nullable(),
  timings: Timings,
  supportRequests: z.array(SupportRequest),
});
export type IncidentDetail = z.infer<typeof IncidentDetail>;

// ── Bitácora (E5 §3.8) ────────────────────────────────────────────────────

export const EventType = z.enum([
  'INCIDENT_REGISTERED', 'INCIDENT_UPDATED', 'ASSIGNED', 'ACCEPTED', 'REJECTED', 'STAGE_CHANGED',
  'SUPPORT_REQUESTED', 'SUPPORT_RESOLVED', 'NOTE_ADDED', 'CLOSED', 'CANCELLED',
]);
export type EventType = z.infer<typeof EventType>;

/** Esquema de `details` por tipo de evento (E5 §3.8). */
export const EventDetailsByType = {
  INCIDENT_REGISTERED: z.strictObject({}),
  /** Una sola entrada por edición, con todos los campos cambiados (RT-01). */
  INCIDENT_UPDATED: z.strictObject({
    changes: z
      .array(z.strictObject({ field: z.enum(['description', 'priorityCode']), old: z.string(), new: z.string() }))
      .min(1),
  }),
  ASSIGNED: z.strictObject({ brigadistId: Uuid, callSign: z.string() }),
  ACCEPTED: z.strictObject({}),
  REJECTED: z.strictObject({ reason: RejectionReason }),
  STAGE_CHANGED: z.strictObject({}),
  SUPPORT_REQUESTED: z.strictObject({ supportType: SupportType }),
  SUPPORT_RESOLVED: z.strictObject({ note: z.string().optional() }),
  /** `noteId`: el id que generó el cliente, para no duplicar la nota (P-02). */
  NOTE_ADDED: z.strictObject({ noteId: Uuid, text: z.string() }),
  CLOSED: z.strictObject({ note: z.string().optional() }),
  CANCELLED: z.strictObject({ reason: z.string() }),
} as const satisfies Record<EventType, z.ZodType>;

export const IncidentEvent = z.object({
  /** Orden de la bitácora. */
  id: z.number().int(),
  incidentId: Uuid,
  occurredAt: Timestamp,
  eventType: EventType,
  fromStage: Stage.nullable().optional(),
  toStage: Stage.nullable().optional(),
  actor: z.object({
    role: z.enum(['ADMIN', 'BRIGADIST', 'SYSTEM']),
    userId: Uuid.nullable().optional(),
    displayName: z.string().nullable().optional(),
    deviceType: DeviceType.nullable().optional(),
  }),
  incidentVersion: z.number().int(),
  details: z.record(z.string(), z.unknown()),
});
export type IncidentEvent = z.infer<typeof IncidentEvent>;

export const IncidentEventList = z.object({ items: z.array(IncidentEvent) });

export const NoteCreate = z.strictObject({ id: Uuid, text: z.string().trim().min(1).max(500) });
export type NoteCreate = z.infer<typeof NoteCreate>;

/** GET /snapshot/operations: foto inicial de la TV y el smartphone (ADR-002, R-04). */
export const OperationsSnapshot = z.object({
  serverTime: Timestamp,
  /** Solo incidentes activos. */
  incidents: z.array(IncidentSummary),
  brigadists: z.array(Brigadist),
  pendingSupportRequests: z.array(SupportRequest),
});
export type OperationsSnapshot = z.infer<typeof OperationsSnapshot>;
