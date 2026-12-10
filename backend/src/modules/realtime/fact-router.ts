// Convierte cada hecho de dominio en los eventos de E7 §3, por sala. Función pura:
// no toca sockets ni la base de datos, así que cada regla se prueba aislada.
//
// Privacidad (R-05, RNF-09): la sala `displays` recibe las mismas cargas sin el
// `displayName` de los brigadistas. El reloj (`brigadist:{id}`) solo recibe lo suyo.
import type { BrigadistRef } from '../../../../shared/contracts/auth.ts';
import type { IncidentSummary } from '../../../../shared/contracts/incidents.ts';
import type { Brigadist } from '../../../../shared/contracts/personnel.ts';
import type { RealtimeEventName, RealtimePayload } from '../../../../shared/contracts/realtime.ts';
import type { SupportRequest } from '../../../../shared/contracts/support.ts';
import type { DomainFact } from '../../platform/bus.ts';

export const ROOM_ADMINS = 'admins';
export const ROOM_DISPLAYS = 'displays';
export const brigadistRoom = (brigadistId: string): string => `brigadist:${brigadistId}`;
export const sessionRoom = (sessionId: string): string => `session:${sessionId}`;

export interface Emission<E extends RealtimeEventName = RealtimeEventName> {
  room: string;
  event: E;
  payload: RealtimePayload<E>;
}

/** Eventos que produce `fact`, con `serverTime` en cada carga (ADR-011). */
export function routeFact(fact: DomainFact, serverTime: string): Emission[] {
  const out: Emission[] = [];
  const emit = <E extends RealtimeEventName>(room: string, event: E, payload: RealtimePayload<E>) =>
    out.push({ room, event, payload } as Emission);
  /** Mismo evento a admins (completo) y displays (sin nombres). */
  const toOperations = <E extends RealtimeEventName>(event: E, full: RealtimePayload<E>, redacted: RealtimePayload<E>) => {
    emit(ROOM_ADMINS, event, full);
    emit(ROOM_DISPLAYS, event, redacted);
  };
  const incidentChanged = (
    change: RealtimePayload<'incident.changed'>['change'],
    incident: IncidentSummary,
    previousPriorityCode: RealtimePayload<'incident.changed'>['previousPriorityCode'] = null,
  ) =>
    toOperations(
      'incident.changed',
      { serverTime, change, previousPriorityCode, incident },
      { serverTime, change, previousPriorityCode, incident: redactIncident(incident) },
    );

  switch (fact.type) {
    case 'IncidentRegistered':
      toOperations(
        'incident.registered',
        { serverTime, incident: fact.incident },
        { serverTime, incident: redactIncident(fact.incident) },
      );
      break;

    case 'IncidentUpdated':
      incidentChanged('UPDATED', fact.incident, fact.previousPriorityCode);
      if (fact.mission) {
        emit(brigadistRoom(fact.mission.brigadistId), 'mission.changed', { serverTime, change: 'UPDATED', mission: fact.mission.mission });
      }
      break;

    case 'IncidentStageChanged':
      incidentChanged(fact.change, fact.incident);
      if (fact.mission) {
        emit(brigadistRoom(fact.mission.brigadistId), 'mission.changed', { serverTime, change: fact.change, mission: fact.mission.mission });
      }
      break;

    case 'AssignmentCreated':
      incidentChanged('ASSIGNED', fact.incident);
      emit(brigadistRoom(fact.mission.brigadistId), 'mission.assigned', { serverTime, mission: fact.mission.mission });
      break;

    case 'AssignmentEnded':
      emit(brigadistRoom(fact.brigadist.id), 'mission.ended', {
        serverTime,
        assignmentId: fact.assignmentId,
        incidentId: fact.incidentId,
        folio: fact.folio,
        reason: fact.reason,
        incidentVersion: fact.incidentVersion,
        brigadist: fact.brigadist,
      });
      break;

    case 'AvailabilityChanged':
      toOperations(
        'brigadist.changed',
        { serverTime, brigadist: fact.brigadist },
        { serverTime, brigadist: redactBrigadist(fact.brigadist) },
      );
      break;

    case 'LocationUpdated': {
      const payload = { serverTime, brigadistId: fact.brigadistId, lastLocation: fact.lastLocation };
      toOperations('brigadist.location', payload, payload);
      break;
    }

    case 'SupportRequested':
    case 'SupportResolved': {
      const event = fact.type === 'SupportRequested' ? 'support.requested' : 'support.resolved';
      toOperations(
        event,
        { serverTime, supportRequest: fact.supportRequest },
        { serverTime, supportRequest: redactSupport(fact.supportRequest) },
      );
      emit(brigadistRoom(fact.supportRequest.brigadist.id), event, { serverTime, supportRequest: fact.supportRequest });
      // El contador de apoyos pendientes cambió (E7 §3.1).
      incidentChanged('SUPPORT_CHANGED', fact.incident);
      if (fact.mission) {
        emit(brigadistRoom(fact.mission.brigadistId), 'mission.changed', {
          serverTime,
          change: 'SUPPORT_CHANGED',
          mission: fact.mission.mission,
        });
      }
      break;
    }

    case 'SessionRevoked':
      break; // No es un evento: realtime desconecta los sockets de la sesión.
  }
  return out;
}

// ── Sin displayName para la TV (R-05) ───────────────────────────────────────

function redactRef(ref: BrigadistRef): BrigadistRef {
  return { id: ref.id, callSign: ref.callSign };
}

function redactIncident(incident: IncidentSummary): IncidentSummary {
  return { ...incident, assignedBrigadist: incident.assignedBrigadist && redactRef(incident.assignedBrigadist) };
}

function redactBrigadist(brigadist: Brigadist): Brigadist {
  const { displayName: _omitted, ...rest } = brigadist;
  return rest;
}

function redactSupport(request: SupportRequest): SupportRequest {
  return { ...request, brigadist: redactRef(request.brigadist) };
}
