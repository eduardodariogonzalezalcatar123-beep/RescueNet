// Ciclo operativo (docs/api/openapi.yaml: assignment, stage, StageCommand, CommandResult; ADR-010).
import { z } from 'zod';
import { PriorityCode, RejectionReason, Stage, Timestamp, Uuid } from './common.ts';
import { GeoPoint } from './geo.ts';
import { IncidentDetail, IncidentTypeCode } from './incidents.ts';
import { Brigadist } from './personnel.ts';
import { SupportRequest } from './support.ts';

export const AssignRequest = z.strictObject({ brigadistId: Uuid });
export type AssignRequest = z.infer<typeof AssignRequest>;

/** Unión discriminada por `target`: el destino define la operación (ADR-010, decisión 3). */
export const StageCommand = z.discriminatedUnion('target', [
  z.strictObject({ target: z.enum(['ACCEPTED', 'EN_ROUTE', 'ON_SITE', 'CONTROLLED']) }),
  z.strictObject({ target: z.literal('REJECTED'), reason: RejectionReason }),
  z.strictObject({ target: z.literal('CLOSED'), note: z.string().trim().max(500).optional() }),
  z.strictObject({ target: z.literal('CANCELLED'), reason: z.string().trim().min(1).max(500) }),
]);
export type StageCommand = z.infer<typeof StageCommand>;

export const CommandResult = z.object({
  /** false = reintento sin efecto (idempotencia). */
  changed: z.boolean(),
  incident: IncidentDetail,
  serverTime: Timestamp,
});
export type CommandResult = z.infer<typeof CommandResult>;

/** Lo mínimo que el reloj necesita de su misión (RNF-11). */
export const WatchMission = z.object({
  assignmentId: Uuid,
  incidentId: Uuid,
  folio: z.string(),
  typeCode: IncidentTypeCode,
  priorityCode: PriorityCode,
  /** Puede truncarse en la interfaz del reloj. */
  description: z.string(),
  location: GeoPoint.extend({ reference: z.string().nullable().optional() }),
  stage: Stage,
  stageChangedAt: Timestamp,
  version: z.number().int(),
  assignedAt: Timestamp,
  supportRequests: z.array(SupportRequest).optional(),
});
export type WatchMission = z.infer<typeof WatchMission>;

/** GET /me/mission: foto inicial del reloj. */
export const WatchSnapshot = z.object({
  serverTime: Timestamp,
  brigadist: Brigadist,
  mission: WatchMission.nullable(),
});
export type WatchSnapshot = z.infer<typeof WatchSnapshot>;
