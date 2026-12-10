// Eventos Socket.IO servidor → cliente (docs/07-eventos-socketio.md; esquemas Rt* de openapi.yaml).
// Todas las cargas llevan serverTime para corregir el desfase de reloj (ADR-011).
import { z } from 'zod';
import { PriorityCode, Timestamp, Uuid } from './common.ts';
import { IncidentSummary } from './incidents.ts';
import { Brigadist, LastLocation } from './personnel.ts';
import { SupportRequest } from './support.ts';
import { WatchMission } from './dispatch.ts';

/** Qué provocó el cambio; los clientes lo usan para decidir alertas (E7 §3.1, CU-19). */
export const RtIncidentChange = z.enum([
  'REGISTERED', 'UPDATED', 'ASSIGNED', 'ACCEPTED', 'REJECTED', 'STAGE_CHANGED', 'CLOSED', 'CANCELLED', 'SUPPORT_CHANGED',
]);
export type RtIncidentChange = z.infer<typeof RtIncidentChange>;

export const RtIncidentRegistered = z.object({ serverTime: Timestamp, incident: IncidentSummary });
export type RtIncidentRegistered = z.infer<typeof RtIncidentRegistered>;

export const RtIncidentChanged = z.object({
  serverTime: Timestamp,
  change: RtIncidentChange,
  /** Solo si change = UPDATED y cambió la prioridad. */
  previousPriorityCode: PriorityCode.nullable().optional(),
  incident: IncidentSummary,
});
export type RtIncidentChanged = z.infer<typeof RtIncidentChanged>;

export const RtBrigadistChanged = z.object({ serverTime: Timestamp, brigadist: Brigadist });
export type RtBrigadistChanged = z.infer<typeof RtBrigadistChanged>;

export const RtBrigadistLocation = z.object({ serverTime: Timestamp, brigadistId: Uuid, lastLocation: LastLocation });
export type RtBrigadistLocation = z.infer<typeof RtBrigadistLocation>;

export const RtSupportEvent = z.object({ serverTime: Timestamp, supportRequest: SupportRequest });
export type RtSupportEvent = z.infer<typeof RtSupportEvent>;

export const RtMissionAssigned = z.object({ serverTime: Timestamp, mission: WatchMission });
export type RtMissionAssigned = z.infer<typeof RtMissionAssigned>;

export const RtMissionChanged = z.object({ serverTime: Timestamp, change: RtIncidentChange, mission: WatchMission });
export type RtMissionChanged = z.infer<typeof RtMissionChanged>;

export const RtMissionEndReason = z.enum(['CLOSED', 'CANCELLED', 'REJECTED']);
export type RtMissionEndReason = z.infer<typeof RtMissionEndReason>;

export const RtMissionEnded = z.object({
  serverTime: Timestamp,
  assignmentId: Uuid,
  incidentId: Uuid,
  folio: z.string(),
  reason: RtMissionEndReason,
  incidentVersion: z.number().int(),
  brigadist: Brigadist,
});
export type RtMissionEnded = z.infer<typeof RtMissionEnded>;

/** Campo `data` del `connect_error` del handshake (E7 §1.1). */
export const RtConnectError = z.object({ code: z.enum(['UNAUTHENTICATED', 'UNSUPPORTED_PROTOCOL']) });
export type RtConnectError = z.infer<typeof RtConnectError>;

/** Los 9 eventos de E7 §3 con el esquema de su carga. */
export const RealtimeEvents = {
  'incident.registered': RtIncidentRegistered,
  'incident.changed': RtIncidentChanged,
  'brigadist.changed': RtBrigadistChanged,
  'brigadist.location': RtBrigadistLocation,
  'support.requested': RtSupportEvent,
  'support.resolved': RtSupportEvent,
  'mission.assigned': RtMissionAssigned,
  'mission.changed': RtMissionChanged,
  'mission.ended': RtMissionEnded,
} as const;
export type RealtimeEventName = keyof typeof RealtimeEvents;
export type RealtimePayload<E extends RealtimeEventName> = z.infer<(typeof RealtimeEvents)[E]>;
