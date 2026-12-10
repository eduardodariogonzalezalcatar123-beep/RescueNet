// Ejemplos JSON reales del servidor para probar los tipos de Kotlin (R-06, decisión H4-D).
//
// Cada archivo `<nombre>.json` de esta carpeta es una respuesta o un evento que el
// servidor produjo de verdad (lo genera `npm run fixtures:generate`), con los UUID,
// las horas y los tokens normalizados a valores estables. Este mapa dice con qué
// esquema Zod se valida cada uno; `fixtures.test.ts` comprueba que todos lo cumplan.
import type { z } from 'zod';
import { HealthResponse } from '../contracts/health.ts';
import { PairingApproved, PairingCreated, PairingPending, Principal, SessionGrant } from '../contracts/auth.ts';
import { Catalogs } from '../contracts/catalogs.ts';
import { Problem } from '../contracts/problem.ts';
import { Brigadist, BrigadistList } from '../contracts/personnel.ts';
import { IncidentDetail, IncidentEventList, IncidentPage, OperationsSnapshot } from '../contracts/incidents.ts';
import { CommandResult, WatchSnapshot } from '../contracts/dispatch.ts';
import { RealtimeEvents } from '../contracts/realtime.ts';
import { Directory } from '../contracts/reference.ts';
import { SupportRequest, SupportRequestList } from '../contracts/support.ts';

export const FIXTURE_SCHEMAS = {
  // REST
  'health': HealthResponse,
  'session-grant.admin': SessionGrant,
  'session-grant.watch': SessionGrant,
  'principal.admin': Principal,
  'catalogs': Catalogs,
  'problem.validation-failed': Problem,
  'problem.invalid-transition': Problem,
  'pairing-created': PairingCreated,
  'pairing-pending': PairingPending,
  'pairing-approved.watch': PairingApproved,
  'brigadist.availability': Brigadist,
  'brigadist-list.near': BrigadistList,
  'incident-detail.registered': IncidentDetail,
  'incident-detail.closed': IncidentDetail,
  'incident-page.active': IncidentPage,
  'incident-events.closed': IncidentEventList,
  'command-result.assigned': CommandResult,
  'operations-snapshot.admin': OperationsSnapshot,
  'operations-snapshot.display': OperationsSnapshot,
  'watch-snapshot.on-mission': WatchSnapshot,
  'support-request.pending': SupportRequest,
  'support-request.resolved': SupportRequest,
  'support-request-list.pending': SupportRequestList,
  'directory': Directory,
  // Socket.IO (E7).
  'rt.incident-registered': RealtimeEvents['incident.registered'],
  'rt.incident-changed.assigned': RealtimeEvents['incident.changed'],
  'rt.incident-changed.updated': RealtimeEvents['incident.changed'],
  'rt.brigadist-changed': RealtimeEvents['brigadist.changed'],
  'rt.brigadist-location': RealtimeEvents['brigadist.location'],
  'rt.mission-assigned': RealtimeEvents['mission.assigned'],
  'rt.mission-changed': RealtimeEvents['mission.changed'],
  'rt.mission-ended': RealtimeEvents['mission.ended'],
  'rt.support-requested': RealtimeEvents['support.requested'],
  'rt.support-resolved': RealtimeEvents['support.resolved'],
} as const satisfies Record<string, z.ZodType>;

export type FixtureName = keyof typeof FIXTURE_SCHEMAS;
